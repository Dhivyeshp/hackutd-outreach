import type { AUTO_KINDS } from './kind';

/** Made-up people to show a template with before anyone real is picked. */
export const EXAMPLES = {
  FACULTY: { name: 'Dr. Jane Smith', title: 'Associate Professor', department: 'Computer Science', uni: 'Example University', company: '', industry: '', website: '', location: '', email: 'jane@example.edu' },
  SPONSOR: { name: '', title: '', department: '', uni: '', company: 'Example Corp', industry: 'Software', website: 'https://example.com', location: 'Dallas', email: 'partnerships@example.com' },
} satisfies Record<(typeof AUTO_KINDS)[number], object>;
