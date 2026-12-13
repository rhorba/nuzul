output "backup_bucket" {
  description = "ObjectStore destinationPath: s3://<backup_bucket>/<backup_prefix>"
  value       = aws_s3_bucket.backups.bucket
}

output "backup_destination_path" {
  description = "Paste into deploy/platform/postgres-backup.yaml (ObjectStore spec.configuration.destinationPath)."
  value       = "s3://${aws_s3_bucket.backups.bucket}/${var.backup_prefix}"
}

output "backup_replica_bucket" {
  description = "Cross-region replica, read for a restore when the primary region is lost."
  value       = aws_s3_bucket.backups_replica.bucket
}

output "pg_backup_user" {
  description = "Create its access key outside Terraform: aws iam create-access-key --user-name <this>"
  value       = aws_iam_user.pg_backup.name
}

output "tf_plan_role_arn" {
  description = "Set as the GitHub repository variable AWS_PLAN_ROLE_ARN to switch on the CI plan step."
  value       = aws_iam_role.tf_plan.arn
}
