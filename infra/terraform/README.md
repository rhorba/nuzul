# infra/terraform: AWS for Nuzul (story 6.2)

Postgres backup storage in S3 for the k3s deployment (`deploy/`), plus the identities that use it. Nothing here
has been applied to a real account yet: CI checks it offline (job `terraform` in `.github/workflows/ci.yml`).

| Root | State | Creates |
|---|---|---|
| `bootstrap/` | local (`terraform.tfstate`, git-ignored) | state bucket `nuzul-tfstate-<suffix>` + its KMS key |
| `aws/` | S3 (bootstrap bucket), native lockfile | backups bucket + eu-west-1 replica, 2 KMS keys, replication role, `nuzul-pg-backup` user, GitHub OIDC `nuzul-tf-plan` role |

Design notes (devops doc, "AWS"): Barman owns the 30-day retention on the primary bucket. S3 only expires
non-current versions there (after 7 days). Delete markers are not replicated, so the replica keeps every object for
45 days. The backup user can reach neither the replica nor any other prefix, so one leaked key cannot wipe both
copies.

## First apply

Needs AWS credentials with admin rights for the first run (an SSO profile is best), Terraform ≥ 1.10, and one
`<suffix>` that is globally unique for S3 (for example your initials plus 4 random characters).

```sh
cd infra/terraform/bootstrap
terraform init
terraform apply -var bucket_suffix=<suffix>          # keep the local terraform.tfstate safe (or migrate it, below)

cd ../aws
cp backend.hcl.example backend.hcl                   # bucket + kms_key_id from the bootstrap outputs
cp terraform.tfvars.example terraform.tfvars         # bucket_suffix, state_bucket, state_kms_key_arn
terraform init -backend-config=backend.hcl
terraform apply
```

Optional: move the bootstrap state into its own bucket. Add `backend "s3" { key = "bootstrap/terraform.tfstate"
... }` to `bootstrap/main.tf`, then run `terraform init -migrate-state`.

Then:

- **Backups**: follow `deploy/README.md`, "Backups" (access key, Secret, switch on, first backup, restore drill).
- **CI plan**: set these repository variables (not secrets, none of them is sensitive): `AWS_PLAN_ROLE_ARN` (output
  `tf_plan_role_arn`), `TF_BUCKET_SUFFIX`, `TF_STATE_BUCKET`, `TF_STATE_KMS_KEY_ARN`. The `terraform` job then runs
  `terraform plan` through GitHub OIDC on every PR and push to main. There are no stored AWS keys.
- If the account already has the `token.actions.githubusercontent.com` provider, set
  `create_github_oidc_provider = false`.

## Checks (same as CI)

```sh
terraform fmt -check -recursive
for r in bootstrap aws; do terraform -chdir=$r init -backend=false && terraform -chdir=$r validate && terraform -chdir=$r test; done
tflint --init --config "$PWD/.tflint.hcl" && tflint --recursive --config "$PWD/.tflint.hcl"
checkov -d . --framework terraform --quiet --compact
```

`terraform test` uses mock providers, so it needs no account. Each `tests/*.tftest.hcl` file asserts the security
properties: encryption, public access blocked, TLS-only, replication, least-privilege IAM and the OIDC trust scope.
Each Checkov skip is justified in a `checkov:skip` comment on the resource.

## Removing

The buckets have `prevent_destroy`. Deleting backups is never a side effect of `terraform destroy`: remove the
guard on purpose, empty the buckets, then destroy.
