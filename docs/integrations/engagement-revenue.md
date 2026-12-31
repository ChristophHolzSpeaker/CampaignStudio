# Recording speaking engagements

In Campaign Studio, open **Admin → Leads** and search for the contact. Select the lead, check the submission time and page under **Speaking engagement**, then expand **Record a win for this inquiry**. Enter the agreed EUR contract value without thousands separators and the date the engagement was won in Vienna. A discovery call alone does not count as a win.

**Mark as won** closes the journey. It records one contract against the selected form. Verify the form and value before saving. Repeating the same save is safe. A conflicting entry is rejected and corrections require an operator. This action does not enqueue an Ads conversion or update an external CRM.

Open **Revenue by ad** to see all managed artifact inquiries across all dates, independent of the journey filters. Expand an ad to see its landing page versions. The total represents booked contract value, not collected payments or return on ad spend.

## Attribution and rollout

- Apply migration 055 after 054 before releasing the updated Leads screen. The migration copies only existing same-campaign, same-page visit labels observed by the time of submission. Review historical entries marked as linked visits before assigning revenue. No match means unknown.
- Confirm the Google Ads final URL suffix maps shared labels as in `utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_content={creative}`. Preserve existing parameters. Compare a test URL with the Ads account IDs. The report describes submitted URL labels. Links can be forwarded or edited, and a creative ID does not identify the exact responsive headline combination.
- Verify the published page loads `v10.js?revision=qualified-inquiry-1`. The runtime keeps the initial shared labels in memory for that page. A same-page referrer can supply them for older runtimes. The server obtains the Studio campaign and page version from the published page record. A new visit without these labels does not inherit an earlier ad.
- Review the privacy notice, retention and authorized Studio users before rollout. The snapshot is part of the form event and follows its retention. It can be collected when marketing is denied. It contains no Google click identifier and confers no permission to send data to Google.
- On staging, submit one tagged inquiry with marketing declined and the checkbox clear. Repeat with a different creative. Credit the first one, reload and verify only one win, the exact cents and original page version. Repeat without tags and confirm unknown revenue remains in totals.
