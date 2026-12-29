// Everything about the company using this tool comes from APP_CONFIG (JSON), never from the code.
const DEMO = { company: 'Example Co', email_domain: 'example.com', oidc_issuer: 'https://login.example.com', us_pattern: 'example\\s*co', others: [{ name: 'Other Co', pattern: 'Other\\s*Co' }],
  ask_where: 'your data team', centers_request: 'Ask for the centers file.', usage_request: 'Events for {center} about {events} ({feature}) in the 90 days to {date}.', usage_events: { video: 'video', text: 'texting', translation: 'translation', transcription: 'transcription' },
  message: 'Was it us? {story}' };
let c = DEMO;
if (process.env.APP_CONFIG) {
  c = JSON.parse(process.env.APP_CONFIG);
  for (const k of Object.keys(DEMO)) if (c[k] === undefined || c[k] === '') throw new Error('APP_CONFIG is missing ' + k);
  if (!c.oidc_issuer.startsWith('https://')) throw new Error('oidc_issuer must start with https://');
} else if (process.env.NODE_ENV === 'production') throw new Error('APP_CONFIG is not set');
module.exports = c;
