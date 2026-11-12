export interface EmployerBoardDirectoryEntry {
  id: string;
  name: string;
  kind: 'greenhouse' | 'lever';
  identifier: string;
  category: 'Technology' | 'Finance' | 'Infrastructure' | 'Consumer';
  careersUrl: string;
}

export const EMPLOYER_BOARD_DIRECTORY: readonly EmployerBoardDirectoryEntry[] = [
  { id: 'stripe', name: 'Stripe', kind: 'greenhouse', identifier: 'stripe', category: 'Finance', careersUrl: 'https://stripe.com/jobs' },
  { id: 'cloudflare', name: 'Cloudflare', kind: 'greenhouse', identifier: 'cloudflare', category: 'Infrastructure', careersUrl: 'https://www.cloudflare.com/careers/' },
  { id: 'coinbase', name: 'Coinbase', kind: 'greenhouse', identifier: 'coinbase', category: 'Finance', careersUrl: 'https://www.coinbase.com/careers' },
  { id: 'gitlab', name: 'GitLab', kind: 'greenhouse', identifier: 'gitlab', category: 'Technology', careersUrl: 'https://about.gitlab.com/jobs/' },
  { id: 'grafana-labs', name: 'Grafana Labs', kind: 'greenhouse', identifier: 'grafanalabs', category: 'Technology', careersUrl: 'https://grafana.com/about/careers/' },
  { id: 'twilio', name: 'Twilio', kind: 'greenhouse', identifier: 'twilio', category: 'Technology', careersUrl: 'https://www.twilio.com/en-us/company/jobs' },
  { id: 'datadog', name: 'Datadog', kind: 'greenhouse', identifier: 'datadog', category: 'Infrastructure', careersUrl: 'https://careers.datadoghq.com/' },
  { id: 'figma', name: 'Figma', kind: 'greenhouse', identifier: 'figma', category: 'Technology', careersUrl: 'https://www.figma.com/careers/' },
  { id: 'airbnb', name: 'Airbnb', kind: 'greenhouse', identifier: 'airbnb', category: 'Consumer', careersUrl: 'https://careers.airbnb.com/' },
  { id: 'anthropic', name: 'Anthropic', kind: 'greenhouse', identifier: 'anthropic', category: 'Technology', careersUrl: 'https://www.anthropic.com/careers' },
  { id: 'confluent', name: 'Confluent', kind: 'greenhouse', identifier: 'confluent', category: 'Infrastructure', careersUrl: 'https://www.confluent.io/careers/' },
  { id: 'webflow', name: 'Webflow', kind: 'greenhouse', identifier: 'webflow', category: 'Technology', careersUrl: 'https://webflow.com/careers' },
  { id: 'spotify', name: 'Spotify', kind: 'lever', identifier: 'spotify', category: 'Consumer', careersUrl: 'https://www.lifeatspotify.com/jobs' },
  { id: 'netflix', name: 'Netflix', kind: 'lever', identifier: 'netflix', category: 'Consumer', careersUrl: 'https://jobs.netflix.com/' },
  { id: 'eventbrite', name: 'Eventbrite', kind: 'lever', identifier: 'eventbrite', category: 'Technology', careersUrl: 'https://www.eventbrite.com/careers/' },
  { id: 'veeva', name: 'Veeva Systems', kind: 'lever', identifier: 'veeva', category: 'Technology', careersUrl: 'https://careers.veeva.com/' },
  { id: 'gopuff', name: 'Gopuff', kind: 'lever', identifier: 'gopuff', category: 'Consumer', careersUrl: 'https://www.gopuff.com/go/careers' },
  { id: 'checkr', name: 'Checkr', kind: 'lever', identifier: 'checkr', category: 'Technology', careersUrl: 'https://checkr.com/careers' }
];
