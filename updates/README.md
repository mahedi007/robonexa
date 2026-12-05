# Updates drop folder

To apply an update: upload the update zip **into this folder** and commit to `main`.

The `apply-update` workflow then:
1. unpacks the zip over the repo and deletes the zip,
2. runs **ci**,
3. runs **db-migrate** (safe to repeat),
4. runs **deploy-api**.

Each step only starts if the previous one passed. Cloudflare Pages rebuilds the dashboard by itself.
Follow progress under **Actions → apply-update**.

Rules (enforced by `scripts/apply-update.sh`):
- Zips must not contain `.github/` files. Workflow changes are uploaded by hand.
- The optional `UPDATE.txt` becomes the commit message.
- The optional `DELETE.txt` lists files to remove.

Keep this README here, so the folder stays in the repo when it has no zips.
