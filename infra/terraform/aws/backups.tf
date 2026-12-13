# Postgres backups (CloudNativePG + Barman Cloud plugin): a private, versioned, KMS-encrypted bucket in the
# primary region, replicated to a second region. Barman owns retention on the primary (30 days, set on the
# ObjectStore); S3 only expires old versions there. Deletes are not replicated, so the replica keeps its own
# age-based expiry, longer than Barman's window.

locals {
  tags = {
    project    = "nuzul"
    managed-by = "terraform"
    root       = "aws"
  }

  backups_name   = "nuzul-pg-backups-${var.bucket_suffix}"
  backups_arn    = "arn:aws:s3:::${local.backups_name}"
  replica_name   = "nuzul-pg-backups-replica-${var.bucket_suffix}"
  replica_arn    = "arn:aws:s3:::${local.replica_name}"
  backups_policy = jsonencode(local.tls_only[local.backups_arn])
  replica_policy = jsonencode(local.tls_only[local.replica_arn])
  tls_only = { for arn in [local.backups_arn, local.replica_arn] : arn => {
    Version = "2012-10-17"
    Statement = [{
      Sid       = "DenyInsecureTransport"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [arn, "${arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  } }
}

# ---------- primary ----------

resource "aws_s3_bucket" "backups" {
  # checkov:skip=CKV_AWS_18: access logs would need a third bucket; backup reads and writes come from one IAM user, audited by CloudTrail
  # checkov:skip=CKV2_AWS_62: no consumer for object events; backup health is watched through CNPG's own status and metrics
  bucket = local.backups_name

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_ownership_controls" "backups" {
  bucket = aws_s3_bucket.backups.id
  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_public_access_block" "backups" {
  bucket                  = aws_s3_bucket.backups.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "backups" {
  bucket = aws_s3_bucket.backups.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.backups.arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id

  rule {
    id     = "expire-noncurrent-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = var.noncurrent_days
    }
    expiration {
      expired_object_delete_marker = true
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }

  depends_on = [aws_s3_bucket_versioning.backups]
}

resource "aws_s3_bucket_policy" "backups" {
  bucket = aws_s3_bucket.backups.id
  policy = local.backups_policy

  depends_on = [aws_s3_bucket_public_access_block.backups]
}

resource "aws_s3_bucket_replication_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id
  role   = aws_iam_role.replication.arn

  rule {
    id     = "to-replica-region"
    status = "Enabled"
    filter {}

    # A deleted (or ransomed-then-deleted) backup stays in the replica until it ages out
    delete_marker_replication {
      status = "Disabled"
    }

    source_selection_criteria {
      sse_kms_encrypted_objects {
        status = "Enabled"
      }
    }

    destination {
      bucket = aws_s3_bucket.backups_replica.arn
      encryption_configuration {
        replica_kms_key_id = aws_kms_key.backups_replica.arn
      }
    }
  }

  depends_on = [aws_s3_bucket_versioning.backups, aws_s3_bucket_versioning.backups_replica]
}

# ---------- replica ----------

resource "aws_s3_bucket" "backups_replica" {
  # checkov:skip=CKV_AWS_18: see the primary bucket
  # checkov:skip=CKV2_AWS_62: see the primary bucket
  # checkov:skip=CKV_AWS_144: this IS the cross-region replica
  provider = aws.replica
  bucket   = local.replica_name

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_ownership_controls" "backups_replica" {
  provider = aws.replica
  bucket   = aws_s3_bucket.backups_replica.id
  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_public_access_block" "backups_replica" {
  provider                = aws.replica
  bucket                  = aws_s3_bucket.backups_replica.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "backups_replica" {
  provider = aws.replica
  bucket   = aws_s3_bucket.backups_replica.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "backups_replica" {
  provider = aws.replica
  bucket   = aws_s3_bucket.backups_replica.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.backups_replica.arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "backups_replica" {
  provider = aws.replica
  bucket   = aws_s3_bucket.backups_replica.id

  rule {
    id     = "expire-by-age"
    status = "Enabled"
    filter {}
    expiration {
      days = var.replica_retention_days
    }
    noncurrent_version_expiration {
      noncurrent_days = var.noncurrent_days
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }

  depends_on = [aws_s3_bucket_versioning.backups_replica]
}

resource "aws_s3_bucket_policy" "backups_replica" {
  provider = aws.replica
  bucket   = aws_s3_bucket.backups_replica.id
  policy   = local.replica_policy

  depends_on = [aws_s3_bucket_public_access_block.backups_replica]
}
