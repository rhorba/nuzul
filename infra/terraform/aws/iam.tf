# Three principals, each scoped to what it does:
#   1. replication role  — S3 assumes it to copy backups to the replica region
#   2. nuzul-pg-backup   — the IAM user the Barman Cloud plugin on k3s signs with. k3s does not run on AWS,
#                          so IRSA / Pod Identity is not available: an access key in a Kubernetes Secret is the
#                          documented exception to "no IAM users for applications". The key is created outside
#                          Terraform (aws iam create-access-key) so the secret never lands in the state file.
#   3. nuzul-tf-plan     — GitHub Actions (OIDC, no stored keys) runs terraform plan with read-only access.
# The photo API user (story 5.3) lives with its bucket in photos.tf.

locals {
  oidc_host         = "token.actions.githubusercontent.com"
  oidc_provider_arn = "arn:aws:iam::${local.account_id}:oidc-provider/${local.oidc_host}"
  state_bucket_arn  = "arn:aws:s3:::${var.state_bucket}"
  state_key         = "aws/terraform.tfstate"

  replication_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ReadSourceConfig"
        Effect   = "Allow"
        Action   = ["s3:GetReplicationConfiguration", "s3:ListBucket"]
        Resource = local.backups_arn
      },
      {
        Sid      = "ReadSourceObjects"
        Effect   = "Allow"
        Action   = ["s3:GetObjectVersionForReplication", "s3:GetObjectVersionAcl", "s3:GetObjectVersionTagging"]
        Resource = "${local.backups_arn}/*"
      },
      {
        Sid      = "WriteReplica"
        Effect   = "Allow"
        Action   = ["s3:ReplicateObject", "s3:ReplicateDelete", "s3:ReplicateTags"]
        Resource = "${local.replica_arn}/*"
      },
      {
        Sid       = "DecryptSource"
        Effect    = "Allow"
        Action    = "kms:Decrypt"
        Resource  = aws_kms_key.backups.arn
        Condition = { StringEquals = { "kms:ViaService" = "s3.${var.region}.amazonaws.com" } }
      },
      {
        Sid       = "EncryptReplica"
        Effect    = "Allow"
        Action    = ["kms:Encrypt", "kms:GenerateDataKey"]
        Resource  = aws_kms_key.backups_replica.arn
        Condition = { StringEquals = { "kms:ViaService" = "s3.${var.replica_region}.amazonaws.com" } }
      },
    ]
  })

  # Barman Cloud needs HeadBucket (s3:ListBucket, which takes no prefix condition) and object read/write/delete
  # (retention) under its prefix only, plus the KMS key the bucket encrypts with.
  pg_backup_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "BucketLevel"
        Effect   = "Allow"
        Action   = ["s3:ListBucket", "s3:GetBucketLocation"]
        Resource = local.backups_arn
      },
      {
        Sid      = "BackupObjects"
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"]
        Resource = "${local.backups_arn}/${var.backup_prefix}/*"
      },
      {
        Sid       = "BackupKey"
        Effect    = "Allow"
        Action    = ["kms:Encrypt", "kms:Decrypt", "kms:GenerateDataKey"]
        Resource  = aws_kms_key.backups.arn
        Condition = { StringEquals = { "kms:ViaService" = "s3.${var.region}.amazonaws.com" } }
      },
    ]
  })

  # plan refreshes every resource of this root: bucket configuration (never object contents), IAM, KMS metadata.
  # State: read the state object, write/delete only its lockfile.
  tf_plan_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "Identity"
        Effect   = "Allow"
        Action   = "sts:GetCallerIdentity"
        Resource = "*"
      },
      {
        Sid    = "ReadBucketConfig"
        Effect = "Allow"
        Action = [
          "s3:GetBucket*", "s3:ListBucket", "s3:GetLifecycleConfiguration", "s3:GetReplicationConfiguration",
          "s3:GetEncryptionConfiguration", "s3:GetAccelerateConfiguration", "s3:GetAnalyticsConfiguration",
          "s3:GetIntelligentTieringConfiguration", "s3:GetInventoryConfiguration", "s3:GetMetricsConfiguration",
        ]
        Resource = [local.backups_arn, local.replica_arn, local.photos_arn]
      },
      {
        Sid    = "ReadCdn"
        Effect = "Allow"
        Action = [
          "cloudfront:GetDistribution", "cloudfront:GetOriginAccessControl", "cloudfront:GetResponseHeadersPolicy",
          "cloudfront:ListTagsForResource",
        ]
        Resource = [
          "arn:aws:cloudfront::${local.account_id}:distribution/*",
          "arn:aws:cloudfront::${local.account_id}:origin-access-control/*",
          "arn:aws:cloudfront::${local.account_id}:response-headers-policy/*",
        ]
      },
      {
        Sid      = "ReadIam"
        Effect   = "Allow"
        Action   = ["iam:Get*", "iam:List*"]
        Resource = "arn:aws:iam::${local.account_id}:*"
      },
      {
        Sid      = "ReadKms"
        Effect   = "Allow"
        Action   = ["kms:DescribeKey", "kms:GetKeyPolicy", "kms:GetKeyRotationStatus", "kms:ListResourceTags"]
        Resource = "arn:aws:kms:*:${local.account_id}:key/*"
      },
      {
        Sid      = "ListKmsAliases"
        Effect   = "Allow"
        Action   = "kms:ListAliases"
        Resource = "*"
      },
      {
        Sid      = "StateList"
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = local.state_bucket_arn
      },
      {
        Sid      = "StateRead"
        Effect   = "Allow"
        Action   = "s3:GetObject"
        Resource = "${local.state_bucket_arn}/${local.state_key}"
      },
      {
        Sid      = "StateLock"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource = "${local.state_bucket_arn}/${local.state_key}.tflock"
      },
      {
        Sid      = "StateKey"
        Effect   = "Allow"
        Action   = ["kms:Decrypt", "kms:Encrypt", "kms:GenerateDataKey"]
        Resource = var.state_kms_key_arn
      },
    ]
  })

  tf_plan_trust = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = local.oidc_provider_arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = { "${local.oidc_host}:aud" = "sts.amazonaws.com" }
        StringLike = { "${local.oidc_host}:sub" = [
          "repo:${var.github_repository}:ref:refs/heads/main",
          "repo:${var.github_repository}:pull_request",
        ] }
      }
    }]
  })
}

# ---------- 1. replication ----------

resource "aws_iam_role" "replication" {
  name = "nuzul-pg-backups-replication"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "s3.amazonaws.com" }
      Action    = "sts:AssumeRole"
      Condition = { StringEquals = { "aws:SourceAccount" = local.account_id } }
    }]
  })
}

resource "aws_iam_role_policy" "replication" {
  name   = "replicate-backups"
  role   = aws_iam_role.replication.id
  policy = local.replication_policy
}

# ---------- 2. Barman Cloud plugin (via a group: no policy attached to the user itself) ----------

resource "aws_iam_user" "pg_backup" {
  # checkov:skip=CKV_AWS_273: machine identity for an off-AWS k3s cluster (no IRSA / SSO for workloads); see header
  name = "nuzul-pg-backup"
}

resource "aws_iam_group" "pg_backup" {
  name = "nuzul-pg-backup"
}

resource "aws_iam_group_policy" "pg_backup" {
  name   = "barman-cloud"
  group  = aws_iam_group.pg_backup.name
  policy = local.pg_backup_policy
}

resource "aws_iam_user_group_membership" "pg_backup" {
  user   = aws_iam_user.pg_backup.name
  groups = [aws_iam_group.pg_backup.name]
}

# ---------- 3. GitHub Actions plan role ----------

resource "aws_iam_openid_connect_provider" "github" {
  count = var.create_github_oidc_provider ? 1 : 0

  url            = "https://${local.oidc_host}"
  client_id_list = ["sts.amazonaws.com"]
}

resource "aws_iam_role" "tf_plan" {
  name                 = "nuzul-tf-plan"
  description          = "terraform plan from GitHub Actions (${var.github_repository}); read-only"
  max_session_duration = 3600
  assume_role_policy   = local.tf_plan_trust

  depends_on = [aws_iam_openid_connect_provider.github]
}

resource "aws_iam_role_policy" "tf_plan" {
  name   = "terraform-plan"
  role   = aws_iam_role.tf_plan.id
  policy = local.tf_plan_policy
}
