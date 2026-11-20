import { json } from '@sveltejs/kit';
import { authenticateBrowserExtension } from '#lib/server/browser-extension-connections.js';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ request }) => {
  const connection = authenticateBrowserExtension(request);
  if (!connection) return json({ error: 'Invalid or revoked Maxer extension connection.' }, { status: 401 });
  if (!connection.permissions.includes('profile:read')) return json({ error: 'This connection does not have permission to read your confirmed profile.' }, { status: 403 });
  try {
    const profile = getConfirmedResumeProfile();
    if (!profile) return json({ error: 'Confirm your resume profile in Maxer before using autofill.' }, { status: 409 });
    return json({
      profile: {
        fullName: profile.fullName,
        email: profile.email,
        phone: profile.phone,
        location: profile.location,
        city: profile.city ?? '',
        state: profile.state ?? '',
        postalCode: profile.postalCode ?? '',
        country: profile.country ?? '',
        linkedinUrl: profile.linkedinUrl ?? '',
        portfolioUrl: profile.portfolioUrl ?? '',
        githubUrl: profile.githubUrl ?? '',
        summary: profile.summary,
        skills: profile.skills,
        experience: profile.experience,
        education: profile.education,
        certifications: profile.certifications,
        projects: profile.projects ?? '',
        volunteerExperience: profile.volunteerExperience ?? '',
        awards: profile.awards ?? '',
        languages: profile.languages ?? ''
      }
    });
  } catch {
    return json({ error: 'The confirmed profile could not be loaded.' }, { status: 500 });
  }
};
