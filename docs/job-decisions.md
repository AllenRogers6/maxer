# Job decisions

The Jobs-only Decision Workspace at `/job-decisions` is a review queue for active postings. It reuses the existing job match and Job Decision Brief; it does not calculate a second fit score.

## Review a posting

Open **Job decisions** from the workspace navigation or the Jobs page. Filter the queue by unreviewed, interested, apply next, revisit, passed, or tracked jobs. Search the queue by title, employer, or location.

Select a posting to review its current Job Decision Brief, including existing qualification evidence, compensation, practical terms, and listing/extraction quality. These are saved match and parser signals, not a guarantee of employer legitimacy or listing accuracy. Confirm important details against the employer's original posting.

## Record a decision

- **Interested** keeps the posting in the saved-job queue.
- **Apply next** creates or reuses an application tracker and links the job to the Applications workspace. It does not open an employer form, autofill it, or submit an application.
- **Revisit** keeps the posting visible for another review.
- **Pass** hides the posting from ordinary job search while retaining it in the decision workspace.

A reason is optional and limited to 500 characters. Every decision is appended to local decision history, so a new choice does not erase the reason for an earlier shortlist or pass. The workspace also reads older saved, hidden, seen, and applied dispositions.

## Compare jobs

Select up to four postings to compare the existing match score, compensation, location, work arrangement, listing status, and whether an application tracker already exists. Missing pay or match values are shown as unavailable rather than inferred.

Job decisions and their history are included in workspace JSON export and removed by **Delete workspace data**. They remain local to the Maxer workspace and are not federated to other cluster nodes.
