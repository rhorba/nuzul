# One customer-managed key per region: S3 replication re-encrypts with a key in the destination region.
# The key policy only lets the account administer the key; use is granted by IAM policies (iam.tf).

locals {
  account_id = data.aws_caller_identity.current.account_id

  key_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "AccountAdministers"
      Effect    = "Allow"
      Principal = { AWS = "arn:aws:iam::${local.account_id}:root" }
      Action    = "kms:*"
      Resource  = "*"
    }]
  })
}

resource "aws_kms_key" "backups" {
  description             = "nuzul Postgres backups (${var.region})"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  policy                  = local.key_policy
}

resource "aws_kms_alias" "backups" {
  name          = "alias/nuzul-pg-backups"
  target_key_id = aws_kms_key.backups.key_id
}

resource "aws_kms_key" "backups_replica" {
  provider = aws.replica

  description             = "nuzul Postgres backup replica (${var.replica_region})"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  policy                  = local.key_policy
}

resource "aws_kms_alias" "backups_replica" {
  provider = aws.replica

  name          = "alias/nuzul-pg-backups-replica"
  target_key_id = aws_kms_key.backups_replica.key_id
}
