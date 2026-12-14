# Weekly Growth Metrics (`data/growth/`)

Aggregate, zero-PII weekly snapshots pulled automatically by `.github/workflows/growth-metrics.yml` (Mondays 4:05am EST / 09:05 UTC + manual dispatch):

- `latest.json` — latest combined Google Search Console + GA4 snapshot
- `YYYY-MM-DD.json` — weekly historical archive snapshots
- `history.json` — week-over-week scorecard trend table

## One-time setup (2 clicks + 2 GitHub Actions secrets)

1. In Google Cloud Console (free tier, no billing required): enable **Google Search Console API** and **Google Analytics Data API**, create 1 Service Account, and download its JSON key.
2. **Click 1 (Search Console):** Property (`ndhorizon.com`) -> **Settings -> Users and permissions -> Add user** -> paste the service account email -> **Full** (required for URL Inspection API indexed-page counts; the script requests read-only OAuth scope).
3. **Click 2 (GA4, `G-XVWTMDNBJK`):** **Admin -> Property access management -> `+` Add users** -> paste the same email -> **Viewer**.
4. Add two repository secrets in `flychico/lydiaslab` (**Settings -> Secrets and variables -> Actions**):
   - `GCP_SERVICE_ACCOUNT_JSON` (full service account JSON key)
   - `GA4_PROPERTY_ID` (numeric GA4 property ID from **Admin -> Property details**)
