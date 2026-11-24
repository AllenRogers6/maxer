export const PROFILE_FIELD_REGISTRY = {
  fullName: { junkie: true },
  firstName: { junkie: true },
  middleName: { junkie: true },
  middleInitial: { junkie: false },
  lastName: { junkie: true },
  nameSuffix: { junkie: false },
  email: { junkie: true },
  phone: { junkie: true },
  phoneCountry: { junkie: false },
  phoneExtension: { junkie: false },
  location: { junkie: false },
  city: { junkie: true },
  cityState: { junkie: false },
  state: { junkie: true },
  postalCode: { junkie: true },
  country: { junkie: true },
  employer: { junkie: false },
  jobTitle: { junkie: false },
  linkedinUrl: { junkie: true },
  githubUrl: { junkie: true },
  portfolioUrl: { junkie: true },
  applicationSource: { junkie: false },
  profileSummary: { junkie: false },
  skillsSummary: { junkie: false },
  experienceSummary: { junkie: false },
  educationSummary: { junkie: false },
  certificationsSummary: { junkie: false },
  projectsSummary: { junkie: false },
  volunteerSummary: { junkie: false },
  awardsSummary: { junkie: false },
  languagesSummary: { junkie: false },
  experienceStartDate: { junkie: false },
  experienceEndDate: { junkie: false },
  experienceCurrent: { junkie: false },
  experienceDescription: { junkie: false },
  educationInstitution: { junkie: false },
  educationDegree: { junkie: false },
  educationField: { junkie: false },
  educationStartDate: { junkie: false },
  educationEndDate: { junkie: false },
  educationGraduationDate: { junkie: false },
  educationGpa: { junkie: false }
} as const;

export type ProfileFieldId = keyof typeof PROFILE_FIELD_REGISTRY;

export type ConfirmedProfileField = ProfileFieldId;

export type JunkieProfileField = {
  [Field in ProfileFieldId]: typeof PROFILE_FIELD_REGISTRY[Field]['junkie'] extends true
    ? Field
    : never
}[ProfileFieldId];

export const PROFILE_FIELD_IDS = Object.freeze(
  Object.keys(PROFILE_FIELD_REGISTRY) as ProfileFieldId[]
);

export const JUNKIE_PROFILE_FIELD_IDS: readonly JunkieProfileField[] = Object.freeze(
  Object.entries(PROFILE_FIELD_REGISTRY)
    .filter(([, metadata]) => metadata.junkie)
    .map(([field]) => field as JunkieProfileField)
);
