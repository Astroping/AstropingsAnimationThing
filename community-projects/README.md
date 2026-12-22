# Community project submissions

Visitors submit projects through the website. Submissions are stored in Supabase and remain hidden until approved.

## One-time setup

1. Create a Supabase project.
2. Open the Supabase SQL Editor and run [`database/community-projects.sql`](../database/community-projects.sql). If the table already exists, rerun this script to add any missing columns and refresh Supabase's API schema cache.
3. In `community-config.js`, set `COMMUNITY_DATABASE_URL` and `COMMUNITY_DATABASE_ANON_KEY` using the project's URL and publishable (anon) key.
4. Deploy the site. The community gallery and its **Submit a project** form are enabled once these settings are present.

The publishable key is intended for browser use. Never put a Supabase `service_role` key in this file. Row-level security lets anyone submit a project and read only published projects; visitors cannot edit or delete submissions.

## Reviewing submissions

In the Supabase Table Editor, open `community_projects` and set `is_published` to `true` for submissions you want to show in the gallery. To remove an item, delete its row there. The site accepts `.astroproj` files up to 8 MB.

Projects are public after approval. Tell submitters not to include personal or sensitive information in their projects or audio.

Existing rows missing required project or display data are kept, but are not returned to the gallery. New submissions require that data.
