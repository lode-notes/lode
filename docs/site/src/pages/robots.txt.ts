import type { APIRoute } from 'astro';

export const GET: APIRoute = ({ site }) => {
  const rules = ['User-agent: *'];
  if (site) {
    rules.push('Allow: /', '', 'Sitemap: ' + new URL(import.meta.env.BASE_URL + 'sitemap-index.xml', site));
  } else {
    rules.push('Disallow: /');
  }

  return new Response(rules.join('\n') + '\n', {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
