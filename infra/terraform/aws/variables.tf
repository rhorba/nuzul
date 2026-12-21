variable "region" {
  description = "Primary region (backups, state)."
  type        = string
  default     = "eu-west-3"
}

variable "replica_region" {
  description = "Region of the backup replica; must differ from region."
  type        = string
  default     = "eu-west-1"

  validation {
    condition     = var.replica_region != var.region
    error_message = "replica_region must differ from region, or the replica protects against nothing."
  }
}

variable "bucket_suffix" {
  description = "Globally unique suffix of the bucket names nuzul-pg-backups-<suffix> and nuzul-pg-backups-replica-<suffix>."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9-]{2,30}[a-z0-9]$", var.bucket_suffix))
    error_message = "bucket_suffix must be 4-32 lowercase letters, digits or hyphens, not starting or ending with a hyphen."
  }
}

variable "backup_prefix" {
  description = "Key prefix the Barman Cloud plugin writes under (destinationPath s3://<bucket>/<prefix>)."
  type        = string
  default     = "nuzul-pg"
}

variable "noncurrent_days" {
  description = "Days an overwritten or deleted backup object version is kept in the primary bucket."
  type        = number
  default     = 7
}

variable "replica_retention_days" {
  description = "Days a replicated object lives in the replica. Barman's own retention (30d) runs on the primary; deletes are not replicated, so the replica expires by age and must outlive that window."
  type        = number
  default     = 45

  validation {
    condition     = var.replica_retention_days > 30
    error_message = "replica_retention_days must exceed the 30-day Barman retention, or the replica could lose the base backup a recovery still needs."
  }
}

variable "state_bucket" {
  description = "State bucket created by infra/terraform/bootstrap (output state_bucket); the plan role reads it."
  type        = string
}

variable "state_kms_key_arn" {
  description = "KMS key of the state bucket (bootstrap output state_kms_key_arn); the plan role decrypts state with it."
  type        = string
}

variable "github_repository" {
  description = "owner/repo whose GitHub Actions runs may assume the plan role."
  type        = string
  default     = "rhorba/nuzul"
}

variable "create_github_oidc_provider" {
  description = "false when the account already has the token.actions.githubusercontent.com provider (one per account)."
  type        = bool
  default     = true
}

variable "web_origins" {
  description = "Origins of the SPA (scheme://host[:port], no path) allowed to PUT photos straight to the bucket (S3 CORS)."
  type        = list(string)

  validation {
    condition     = length(var.web_origins) > 0 && alltrue([for o in var.web_origins : can(regex("^https://[a-z0-9.-]+(:[0-9]{1,5})?$", o))])
    error_message = "web_origins must list at least one https origin, without a path or a wildcard."
  }
}
