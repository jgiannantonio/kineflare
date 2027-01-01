Draft, not yet approved

# Terms and privacy: for the lawyer

The pages are `/terms` and `/privacy`. The words are in `src/content/legal.ts`. They were written
from the code by a developer, not by a lawyer, and say only what the software does. The pages
change with the settings of the server: a demo says so, a live server names the AI companies.

Nobody should open a public server with real generations before a lawyer has approved the text.

## Where each statement comes from

| Statement | Code |
|---|---|
| Who runs the site and where to write | `KINEFLARE_OPERATOR`, `KINEFLARE_CONTACT_EMAIL`; a public server refuses to start without them (`src/server/config.ts`) |
| Password only as a hash | `src/server/passwords.ts` |
| Files are stored as they are added, hidden photo details included | `saveAsset` in `src/server/assets.ts` |
| Sessions: 30 days, 14 without use; cookies | `src/server/auth.ts` |
| Wrong passwords kept for a day, as hashes | `src/server/attempts.ts` |
| Views of posts by visitors, as hashes | `viewerKey` in `src/server/community/shared.ts` |
| What goes to Treg, and the random account number | `tregCall` in `src/server/treg.ts`, `src/server/worker.ts` |
| Files at a web address for the model company | `publicUrl` in `src/server/worker.ts` |
| The list of companies | `src/registry`, models that can be used today |
| Mail through Resend | `src/server/mail.ts` |
| Permission for faces and voices | `src/registry/consent.ts`, stored with the job |
| Everything published is labelled as AI | `src/components/studio/sample.tsx` (`PostMark`) |
| Download and deletion | `src/server/account/export.ts`, `deleteAccount` in `src/server/account/profile.ts` |
| How long things are kept: trash and API calls 30 days, attempts and views a day | `src/server/expiry.ts`, every hour |
| Suspending and hiding | `scripts/admin.mjs` |

## Points to look at

1. **Who the operator is.** A person or a company, with which address, and which country's law applies. The pages name no law, court or postal address.
2. **Liability.** "No promises" is one plain paragraph. It has no limit of liability and no indemnity.
3. **Agreement.** People agree by continuing. The version they agreed to, and when, is not stored.
4. **Age.** 18+ is a statement on the sign-up screen. Nothing checks it.
5. **Faces and voices.** People confirm permission for each job. A false confirmation is possible. Look at biometric and likeness laws, for example BIPA in Illinois, and at the EU AI Act on deepfakes.
6. **AI label.** Posts on the site carry a label. A downloaded file has no added label or watermark.
7. **Sexual content and child safety.** The rules forbid it. The site has no filter of its own; the model companies have theirs. There is no process yet for reporting child abuse material to the authorities.
8. **Copyright complaints.** Complaints go to the contact address. There is no registered DMCA agent.
9. **Companies outside the country.** Some of the model companies are in China. Look at transfers of personal data, and at whether each company's own terms allow passing requests on through Treg.
10. **What Treg and the model companies keep.** Not known to us, and the page says so. A processing agreement with Treg, and with Resend and the host, may be needed.
11. **Rights to the results.** The page claims no ownership and points to the model companies' conditions. Those have not been compared.
12. **Backups.** The backup script never removes deleted files from a backup. The page says that what is deleted can stay there, and offers removal by hand. Decide how long backups may be kept.
13. **GDPR and similar laws.** Legal basis, the right to complain to an authority, and a representative are not on the page.
14. **Server logs of the host or proxy.** They may hold network addresses. That depends on the host, which is not chosen yet, so the page does not mention them.
15. **Changes.** The pages carry no date and no promise to announce changes.
