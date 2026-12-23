# Offline tests (no AWS account): mock providers, `terraform test` in CI and locally.
# They assert the security properties of story 6.2 rather than trusting the code reads right.

mock_provider "aws" {
  override_during = plan

  mock_data "aws_caller_identity" {
    defaults = { account_id = "111122223333" }
  }
  mock_resource "aws_kms_key" {
    defaults = { arn = "arn:aws:kms:eu-west-3:111122223333:key/primary" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::nuzul-pg-backups-test" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::111122223333:role/mock" }
  }
  mock_resource "aws_cloudfront_distribution" {
    defaults = {
      arn         = "arn:aws:cloudfront::111122223333:distribution/EPHOTOS"
      domain_name = "d111111abcdef8.cloudfront.net"
    }
  }
  mock_resource "aws_cloudfront_origin_access_control" {
    defaults = { id = "EOACPHOTOS" }
  }
  mock_resource "aws_cloudfront_response_headers_policy" {
    defaults = { id = "rhp-photos" }
  }
}

mock_provider "aws" {
  alias           = "replica"
  override_during = plan

  mock_resource "aws_kms_key" {
    defaults = { arn = "arn:aws:kms:eu-west-1:111122223333:key/replica" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::nuzul-pg-backups-replica-test" }
  }
}

variables {
  bucket_suffix     = "test"
  state_bucket      = "nuzul-tfstate-test"
  state_kms_key_arn = "arn:aws:kms:eu-west-3:111122223333:key/state"
  web_origins       = ["https://nuzul.example"]
}

run "buckets_are_private_versioned_and_kms_encrypted" {
  command = plan

  assert {
    condition     = aws_s3_bucket.backups.bucket == "nuzul-pg-backups-test" && aws_s3_bucket.backups_replica.bucket == "nuzul-pg-backups-replica-test"
    error_message = "bucket names must follow nuzul-pg-backups[-replica]-<suffix>"
  }

  assert {
    condition = alltrue([for b in [aws_s3_bucket_public_access_block.backups, aws_s3_bucket_public_access_block.backups_replica] :
    b.block_public_acls && b.block_public_policy && b.ignore_public_acls && b.restrict_public_buckets])
    error_message = "both buckets must block every kind of public access"
  }

  assert {
    condition = alltrue([for o in [aws_s3_bucket_ownership_controls.backups, aws_s3_bucket_ownership_controls.backups_replica] :
    one(o.rule).object_ownership == "BucketOwnerEnforced"])
    error_message = "ACLs must be disabled (BucketOwnerEnforced)"
  }

  assert {
    condition = alltrue([for v in [aws_s3_bucket_versioning.backups, aws_s3_bucket_versioning.backups_replica] :
    one(v.versioning_configuration).status == "Enabled"])
    error_message = "versioning is required on both buckets (replication and recovery from overwrites)"
  }

  assert {
    condition     = one(one(aws_s3_bucket_server_side_encryption_configuration.backups.rule).apply_server_side_encryption_by_default).kms_master_key_id == aws_kms_key.backups.arn
    error_message = "the primary bucket must encrypt with the primary customer-managed key"
  }

  assert {
    condition     = one(one(aws_s3_bucket_server_side_encryption_configuration.backups_replica.rule).apply_server_side_encryption_by_default).kms_master_key_id == aws_kms_key.backups_replica.arn
    error_message = "the replica bucket must encrypt with the replica-region key"
  }

  assert {
    condition = alltrue([for s in [aws_s3_bucket_server_side_encryption_configuration.backups, aws_s3_bucket_server_side_encryption_configuration.backups_replica] :
    one(one(s.rule).apply_server_side_encryption_by_default).sse_algorithm == "aws:kms"])
    error_message = "SSE must be aws:kms"
  }

  assert {
    condition     = aws_kms_key.backups.enable_key_rotation && aws_kms_key.backups_replica.enable_key_rotation
    error_message = "KMS key rotation must be on"
  }

  assert {
    condition = alltrue([for p in [aws_s3_bucket_policy.backups.policy, aws_s3_bucket_policy.backups_replica.policy] :
      anytrue([for s in jsondecode(p).Statement :
    s.Effect == "Deny" && s.Action == "s3:*" && s.Condition.Bool["aws:SecureTransport"] == "false"])])
    error_message = "both bucket policies must deny non-TLS requests"
  }

  assert {
    condition     = !strcontains(aws_kms_key.backups.policy, "\"AWS\":\"*\"") && !strcontains(aws_kms_key.backups.policy, "\"Principal\":\"*\"")
    error_message = "the key policy must not grant a wildcard principal"
  }
}

run "backups_replicate_to_a_second_region_and_keep_deletes_out" {
  command = plan

  assert {
    condition     = one(aws_s3_bucket_replication_configuration.backups.rule).status == "Enabled"
    error_message = "replication must be enabled"
  }

  assert {
    condition     = one(one(aws_s3_bucket_replication_configuration.backups.rule).destination).bucket == aws_s3_bucket.backups_replica.arn
    error_message = "replication must target the replica bucket"
  }

  assert {
    condition     = one(one(one(aws_s3_bucket_replication_configuration.backups.rule).destination).encryption_configuration).replica_kms_key_id == aws_kms_key.backups_replica.arn
    error_message = "replicas must be re-encrypted with the replica-region key"
  }

  assert {
    condition     = one(one(aws_s3_bucket_replication_configuration.backups.rule).delete_marker_replication).status == "Disabled"
    error_message = "deletes must not propagate to the replica (ransomware / mistake protection)"
  }

  assert {
    condition     = one(one(aws_s3_bucket_lifecycle_configuration.backups_replica.rule).expiration).days > 30
    error_message = "the replica must outlive Barman's 30-day retention"
  }

  assert {
    # expired_object_delete_marker and days are mutually exclusive in S3: a delete-marker-only expiration ages nothing out
    condition = alltrue([for r in aws_s3_bucket_lifecycle_configuration.backups.rule :
    alltrue([for e in r.expiration : e.expired_object_delete_marker == true])])
    error_message = "S3 must not age out current objects on the primary: Barman owns that retention"
  }

  assert {
    condition = alltrue([for l in [aws_s3_bucket_lifecycle_configuration.backups, aws_s3_bucket_lifecycle_configuration.backups_replica] :
    one(one(l.rule).abort_incomplete_multipart_upload).days_after_initiation == 1])
    error_message = "unfinished multipart uploads must be cleaned up"
  }
}

run "pg_backup_user_is_scoped_to_its_bucket_prefix_and_key" {
  command = plan

  assert {
    condition     = aws_iam_group_policy.pg_backup.group == "nuzul-pg-backup" && one(aws_iam_user_group_membership.pg_backup.groups[*]) == "nuzul-pg-backup"
    error_message = "the backup user gets its policy through its group"
  }

  assert {
    condition = alltrue([for s in jsondecode(aws_iam_group_policy.pg_backup.policy).Statement :
    s.Effect == "Allow" && !contains(flatten([s.Resource]), "*") && !anytrue([for a in flatten([s.Action]) : endswith(a, "*")])])
    error_message = "no wildcard action or resource in the backup policy"
  }

  assert {
    condition = alltrue([for s in jsondecode(aws_iam_group_policy.pg_backup.policy).Statement :
    s.Resource == "arn:aws:s3:::nuzul-pg-backups-test/nuzul-pg/*" if contains(flatten([s.Action]), "s3:PutObject")])
    error_message = "object writes are limited to the nuzul-pg/ prefix"
  }

  assert {
    condition = alltrue([for s in jsondecode(aws_iam_group_policy.pg_backup.policy).Statement :
    s.Resource == aws_kms_key.backups.arn if anytrue([for a in flatten([s.Action]) : startswith(a, "kms:")])])
    error_message = "KMS use is limited to the backup key"
  }

  assert {
    condition     = !strcontains(aws_iam_group_policy.pg_backup.policy, "replica")
    error_message = "the backup user must not reach the replica (a leaked key cannot wipe both copies)"
  }
}

run "plan_role_trusts_only_this_repo_and_cannot_write_state" {
  command = plan

  assert {
    condition = alltrue([for sub in jsondecode(aws_iam_role.tf_plan.assume_role_policy).Statement[0].Condition.StringLike["token.actions.githubusercontent.com:sub"] :
    startswith(sub, "repo:rhorba/nuzul:")])
    error_message = "only rhorba/nuzul workflows may assume the plan role"
  }

  assert {
    condition     = jsondecode(aws_iam_role.tf_plan.assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:aud"] == "sts.amazonaws.com"
    error_message = "the OIDC audience must be pinned to sts.amazonaws.com"
  }

  assert {
    condition = alltrue([for s in jsondecode(aws_iam_role_policy.tf_plan.policy).Statement :
    alltrue([for r in flatten([s.Resource]) : endswith(r, ".tflock")]) if anytrue([for a in flatten([s.Action]) : contains(["s3:PutObject", "s3:DeleteObject"], a)])])
    error_message = "the plan role may write only the state lockfile"
  }

  assert {
    condition = alltrue([for s in jsondecode(aws_iam_role_policy.tf_plan.policy).Statement :
    contains(["sts:GetCallerIdentity", "kms:ListAliases"], s.Action) if contains(flatten([s.Resource]), "*")])
    error_message = "wildcard resources only for actions that take no resource"
  }

  assert {
    condition = alltrue([for s in jsondecode(aws_iam_role_policy.tf_plan.policy).Statement :
    !contains(flatten([s.Action]), "s3:GetObject") if anytrue([for r in flatten([s.Resource]) : strcontains(r, "nuzul-pg-backups")])])
    error_message = "the plan role must never read backup contents"
  }

  assert {
    condition     = length(aws_iam_openid_connect_provider.github) == 1
    error_message = "the GitHub OIDC provider is created by default"
  }
}

run "existing_oidc_provider_is_reused" {
  command = plan

  variables {
    create_github_oidc_provider = false
  }

  assert {
    condition     = length(aws_iam_openid_connect_provider.github) == 0
    error_message = "no second provider when the account already has one"
  }

  assert {
    condition     = jsondecode(aws_iam_role.tf_plan.assume_role_policy).Statement[0].Principal.Federated == "arn:aws:iam::111122223333:oidc-provider/token.actions.githubusercontent.com"
    error_message = "the trust policy still points at the account's provider"
  }
}

run "replica_in_the_same_region_is_rejected" {
  command = plan

  variables {
    replica_region = "eu-west-3"
  }

  expect_failures = [var.replica_region]
}

run "replica_shorter_than_barman_retention_is_rejected" {
  command = plan

  variables {
    replica_retention_days = 30
  }

  expect_failures = [var.replica_retention_days]
}

run "invalid_bucket_suffix_is_rejected" {
  command = plan

  variables {
    bucket_suffix = "Bad_Suffix"
  }

  expect_failures = [var.bucket_suffix]
}

# ---------- story 5.3: hotel photos ----------

run "photos_bucket_is_private_and_only_the_cdn_reads_confirmed_photos" {
  command = plan

  assert {
    condition     = aws_s3_bucket.photos.bucket == "nuzul-photos-test"
    error_message = "the photo bucket is nuzul-photos-<suffix>"
  }

  assert {
    condition = (aws_s3_bucket_public_access_block.photos.block_public_acls && aws_s3_bucket_public_access_block.photos.block_public_policy
    && aws_s3_bucket_public_access_block.photos.ignore_public_acls && aws_s3_bucket_public_access_block.photos.restrict_public_buckets)
    error_message = "the photo bucket blocks every kind of public access: photos are public through CloudFront only"
  }

  assert {
    condition     = one(aws_s3_bucket_ownership_controls.photos.rule).object_ownership == "BucketOwnerEnforced"
    error_message = "ACLs must be disabled (BucketOwnerEnforced)"
  }

  assert {
    # HCL does not short-circuit: pick the statement by Sid before reading its Bool condition
    condition = anytrue([for s in jsondecode(aws_s3_bucket_policy.photos.policy).Statement :
    s.Effect == "Deny" && s.Action == "s3:*" && s.Condition.Bool["aws:SecureTransport"] == "false" if s.Sid == "DenyInsecureTransport"])
    error_message = "the photo bucket policy must deny non-TLS requests"
  }

  assert {
    condition = alltrue([for s in jsondecode(aws_s3_bucket_policy.photos.policy).Statement :
      s.Principal == { Service = "cloudfront.amazonaws.com" } && s.Action == "s3:GetObject"
      && s.Resource == "arn:aws:s3:::nuzul-photos-test/hotels/*"
      && s.Condition.StringEquals["AWS:SourceArn"] == aws_cloudfront_distribution.photos.arn
    if s.Effect == "Allow"])
    error_message = "the only grant is GetObject on hotels/* to this distribution: uploads/ is never served"
  }

  assert {
    condition     = one(aws_s3_bucket_versioning.photos.versioning_configuration).status == "Enabled"
    error_message = "versioning lets a deleted photo be restored"
  }

  assert {
    # Rules are picked by id: the empty filter of abort-multipart has no prefix known at plan time
    condition = ({ for r in aws_s3_bucket_lifecycle_configuration.photos.rule : r.id => one(r.filter).prefix if r.id != "abort-multipart" }
    == { "expire-unconfirmed-uploads" = "uploads/", "expire-deleted-photos" = "hotels/" })
    error_message = "the expiring rules are scoped to uploads/ and hotels/"
  }

  assert {
    condition     = [for r in aws_s3_bucket_lifecycle_configuration.photos.rule : one(r.expiration).days if r.id == "expire-unconfirmed-uploads"] == [1]
    error_message = "unconfirmed uploads expire after a day"
  }

  assert {
    # A current object under hotels/ is a live photo: only delete markers expire there, never photos by age
    condition = alltrue([for r in aws_s3_bucket_lifecycle_configuration.photos.rule :
    alltrue([for e in r.expiration : e.expired_object_delete_marker == true]) if r.id == "expire-deleted-photos"])
    error_message = "S3 must never age out a live photo under hotels/"
  }

  assert {
    condition     = toset([for r in aws_s3_bucket_lifecycle_configuration.photos.rule : r.id if length(r.expiration) > 0]) == toset(["expire-unconfirmed-uploads", "expire-deleted-photos"])
    error_message = "only the two scoped rules expire objects, never a whole-bucket rule"
  }
}

run "photos_cdn_is_https_read_only_with_nosniff" {
  command = plan

  assert {
    condition     = one(aws_cloudfront_distribution.photos.default_cache_behavior).viewer_protocol_policy == "redirect-to-https"
    error_message = "photos are served over HTTPS"
  }

  assert {
    condition     = toset(one(aws_cloudfront_distribution.photos.default_cache_behavior).allowed_methods) == toset(["GET", "HEAD"])
    error_message = "the CDN is read-only"
  }

  assert {
    condition     = one(aws_cloudfront_distribution.photos.origin).origin_access_control_id == aws_cloudfront_origin_access_control.photos.id
    error_message = "CloudFront reads the bucket through OAC (no public bucket, no legacy OAI)"
  }

  assert {
    condition     = aws_cloudfront_origin_access_control.photos.signing_behavior == "always" && aws_cloudfront_origin_access_control.photos.signing_protocol == "sigv4"
    error_message = "OAC must sign every origin request"
  }

  assert {
    condition     = one(one(aws_cloudfront_response_headers_policy.photos.security_headers_config).content_type_options).override
    error_message = "X-Content-Type-Options: nosniff on every photo (an uploaded file is never run as script or HTML)"
  }

  assert {
    condition     = one(aws_cloudfront_distribution.photos.default_cache_behavior).response_headers_policy_id == aws_cloudfront_response_headers_policy.photos.id
    error_message = "the distribution uses the nosniff headers policy"
  }
}

run "photos_api_user_reaches_only_its_two_prefixes" {
  command = plan

  assert {
    condition     = aws_iam_group_policy.photos_api.group == "nuzul-photos-api" && one(aws_iam_user_group_membership.photos_api.groups[*]) == "nuzul-photos-api"
    error_message = "the photo API user gets its policy through its group"
  }

  assert {
    condition = alltrue([for s in jsondecode(aws_iam_group_policy.photos_api.policy).Statement :
    s.Effect == "Allow" && !contains(flatten([s.Resource]), "*") && !anytrue([for a in flatten([s.Action]) : endswith(a, "*")])])
    error_message = "no wildcard action or resource in the photo policy"
  }

  assert {
    condition = alltrue([for s in jsondecode(aws_iam_group_policy.photos_api.policy).Statement :
      toset(flatten([s.Resource])) == toset(["arn:aws:s3:::nuzul-photos-test/uploads/*", "arn:aws:s3:::nuzul-photos-test/hotels/*"])
    if contains(flatten([s.Action]), "s3:PutObject")])
    error_message = "object access is limited to uploads/* and hotels/*"
  }

  assert {
    condition     = !strcontains(aws_iam_group_policy.photos_api.policy, "nuzul-pg-backups") && !strcontains(aws_iam_group_policy.photos_api.policy, "kms:")
    error_message = "the photo user must not reach the backups or any key"
  }

  assert {
    condition     = !strcontains(aws_iam_group_policy.pg_backup.policy, "nuzul-photos")
    error_message = "the backup user must not reach the photos"
  }
}

run "photo_uploads_cross_origin_only_from_the_spa" {
  command = plan

  assert {
    condition     = one(aws_s3_bucket_cors_configuration.photos.cors_rule).allowed_origins == toset(["https://nuzul.example"])
    error_message = "CORS allows the SPA's origins only"
  }

  assert {
    condition     = one(aws_s3_bucket_cors_configuration.photos.cors_rule).allowed_methods == toset(["PUT"])
    error_message = "the browser only PUTs cross-origin (photos are read through CloudFront)"
  }
}

run "wildcard_web_origin_is_rejected" {
  command = plan

  variables {
    web_origins = ["*"]
  }

  expect_failures = [var.web_origins]
}

run "plain_http_web_origin_is_rejected" {
  command = plan

  variables {
    web_origins = ["http://nuzul.example"]
  }

  expect_failures = [var.web_origins]
}
