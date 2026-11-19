# First-run onboarding

New local owners must finish onboarding before entering the job-search workspace. The root layout redirects authenticated users with an incomplete setup to `/onboarding`; API endpoints remain available to the wizard, and completed users are redirected away from the setup page.

The four-step wizard collects:

- Contact and location details used when preparing applications.
- Professional summary, skills, work history, education, certifications, projects, links, and other profile evidence.
- Target roles, industries, employment types, work arrangement, remote preference, compensation floor, search radius, commute preference, shifts, and keyword filters.
- A final review and explicit confirmation before the information is saved as the confirmed profile.

Users may upload a PDF or DOCX resume, or choose one already stored in Maxer. The wizard reuses the existing local resume extraction endpoint; extracted values populate editable profile fields and are not confirmed until the user reviews and completes setup. Resume upload and parsing failures do not prevent manual profile entry. Additional resumes can be managed later from Documents.

On completion, the API validates the full profile and supported search-preference values, stores the confirmed profile and matching preferences, then writes `preferences.onboarding_completed_at`. The completion timestamp is nullable for new installs. Migration 0076 backfills it for already-initialized owners so an application update does not interrupt existing workspaces.

Profile and resume data remain in Maxer's private local data directory. Resume extraction is local. Any AI document assistance remains a separate, action-specific consent flow; onboarding does not send resume content to an AI provider.
