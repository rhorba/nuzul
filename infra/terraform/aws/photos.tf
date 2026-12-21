# Hotel photos (story 5.3): a private bucket served through CloudFront. The browser PUTs straight to S3 with a URL
# the API presigns (uploads/<hotel>/<key>); the API confirms by copying it to hotels/<hotel>/<id>.<ext>. Only
# hotels/* is readable, and only by this distribution (OAC). Unconfirmed uploads expire after a day.
#
# SSE-S3, not KMS: every object under hotels/ is public through the CDN, so a customer-managed key would protect
# nothing and would need grants for CloudFront and for every presigned PUT.

locals {
  photos_name = "nuzul-photos-${var.bucket_suffix}"
  photos_arn  = "arn:aws:s3:::${local.photos_name}"

  # AWS managed cache policy Managed-CachingOptimized: no cookies, headers or query strings in the key. Photo
  # keys are never overwritten (a new id per photo), so long caching is safe.
  caching_optimized_policy_id = "658327ea-f89d-4fab-a63d-7e88639e58f6"

  photos_bucket_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "DenyInsecureTransport"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource  = [local.photos_arn, "${local.photos_arn}/*"]
        Condition = { Bool = { "aws:SecureTransport" = "false" } }
      },
      {
        Sid       = "CloudFrontReadsConfirmedPhotos"
        Effect    = "Allow"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = "s3:GetObject"
        Resource  = "${local.photos_arn}/hotels/*"
        Condition = { StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.photos.arn } }
      },
    ]
  })

  # The API presigns PUTs under uploads/, reads them on confirm (HeadObject), copies them to hotels/ and deletes.
  # ListBucket lets a missing key answer 404 rather than 403 (PHOTO_NOT_UPLOADED); it lists names, not contents,
  # and every name under hotels/ is public anyway.
  photos_api_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "MissingKeyIs404"
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = local.photos_arn
      },
      {
        Sid      = "PhotoObjects"
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"]
        Resource = ["${local.photos_arn}/uploads/*", "${local.photos_arn}/hotels/*"]
      },
    ]
  })
}

# ---------- bucket ----------

resource "aws_s3_bucket" "photos" {
  # checkov:skip=CKV_AWS_18: reads are logged by CloudFront's standard metrics; writes come from one IAM user, audited by CloudTrail
  # checkov:skip=CKV2_AWS_62: no consumer for object events; the API confirms each upload itself
  # checkov:skip=CKV_AWS_144: photos are re-uploadable content, not records; a second region is not worth its cost
  # checkov:skip=CKV_AWS_145: SSE-S3 on purpose, see the header (public content through the CDN)
  bucket = local.photos_name
}

resource "aws_s3_bucket_ownership_controls" "photos" {
  bucket = aws_s3_bucket.photos.id
  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_public_access_block" "photos" {
  bucket                  = aws_s3_bucket.photos.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "photos" {
  bucket = aws_s3_bucket.photos.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "photos" {
  bucket = aws_s3_bucket.photos.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "photos" {
  bucket = aws_s3_bucket.photos.id

  # A presigned upload never confirmed (tab closed, confirm failed) is garbage after a day
  rule {
    id     = "expire-unconfirmed-uploads"
    status = "Enabled"
    filter {
      prefix = "uploads/"
    }
    expiration {
      days = 1
    }
    noncurrent_version_expiration {
      noncurrent_days = 1
    }
  }

  # A deleted photo can be restored for a week, then it is gone
  rule {
    id     = "expire-deleted-photos"
    status = "Enabled"
    filter {
      prefix = "hotels/"
    }
    noncurrent_version_expiration {
      noncurrent_days = 7
    }
    expiration {
      expired_object_delete_marker = true
    }
  }

  rule {
    id     = "abort-multipart"
    status = "Enabled"
    filter {}
    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }

  depends_on = [aws_s3_bucket_versioning.photos]
}

# The SPA PUTs from its own origin with the signed Content-Type; nothing else crosses origins
resource "aws_s3_bucket_cors_configuration" "photos" {
  bucket = aws_s3_bucket.photos.id
  cors_rule {
    allowed_methods = ["PUT"]
    allowed_origins = var.web_origins
    allowed_headers = ["content-type"]
    max_age_seconds = 3000
  }
}

resource "aws_s3_bucket_policy" "photos" {
  bucket = aws_s3_bucket.photos.id
  policy = local.photos_bucket_policy

  depends_on = [aws_s3_bucket_public_access_block.photos]
}

# ---------- CDN ----------

resource "aws_cloudfront_origin_access_control" "photos" {
  name                              = "nuzul-photos"
  description                       = "CloudFront signs its reads of the photo bucket"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_response_headers_policy" "photos" {
  name    = "nuzul-photos"
  comment = "Photos are images only: no sniffing into script or HTML, no framing"

  security_headers_config {
    content_type_options {
      override = true
    }
    frame_options {
      frame_option = "DENY"
      override     = true
    }
    strict_transport_security {
      access_control_max_age_sec = 31536000
      include_subdomains         = true
      preload                    = true
      override                   = true
    }
    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = true
    }
  }
}

resource "aws_cloudfront_distribution" "photos" {
  # checkov:skip=CKV_AWS_86: standard logs need a log bucket; CloudFront's default metrics are enough at this size
  # checkov:skip=CKV_AWS_68: static public images behind a read-only origin; a WAF would cost more than it protects
  # checkov:skip=CKV2_AWS_47: no WAF, see CKV_AWS_68 (and no Java behind this origin)
  # checkov:skip=CKV_AWS_310: one origin; an outage shows the SPA's photo placeholder, bookings are unaffected
  # checkov:skip=CKV2_AWS_42: the cloudfront.net domain until the project has a custom photo domain
  # checkov:skip=CKV_AWS_174: the default certificate fixes the minimum TLS version; see CKV2_AWS_42
  # checkov:skip=CKV_AWS_305: no root object: only hotels/<hotel>/<photo> keys are served
  # checkov:skip=CKV_AWS_374: hotels are booked from abroad; no geo restriction
  enabled         = true
  comment         = "nuzul hotel photos (hotels/* of ${local.photos_name})"
  price_class     = "PriceClass_100"
  http_version    = "http2and3"
  is_ipv6_enabled = true

  origin {
    origin_id                = "photos"
    domain_name              = aws_s3_bucket.photos.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.photos.id
  }

  # The bucket policy lets CloudFront read hotels/* only: any other path answers 403 from S3
  default_cache_behavior {
    target_origin_id           = "photos"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = local.caching_optimized_policy_id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.photos.id
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }
}

# ---------- API identity (k3s is off-AWS, as for the backup user: see iam.tf) ----------

resource "aws_iam_user" "photos_api" {
  # checkov:skip=CKV_AWS_273: machine identity for an off-AWS k3s cluster (no IRSA / SSO for workloads); see iam.tf
  name = "nuzul-photos-api"
}

resource "aws_iam_group" "photos_api" {
  name = "nuzul-photos-api"
}

resource "aws_iam_group_policy" "photos_api" {
  name   = "hotel-photos"
  group  = aws_iam_group.photos_api.name
  policy = local.photos_api_policy
}

resource "aws_iam_user_group_membership" "photos_api" {
  user   = aws_iam_user.photos_api.name
  groups = [aws_iam_group.photos_api.name]
}
