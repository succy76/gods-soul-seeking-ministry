# GODS SOUL SEEKING MINISTRY

A responsive church portal for Sunday school lessons, messages, member access, Bible reading, and church history. The supplied church image is included as the site logo.

## Features

- Members sign in with their registered phone number and a one-time SMS code.
- Administrators register and deactivate member numbers, publish or schedule PDF lessons and messages, and edit the church story.
- Members can preview lesson details and download the original PDF files.
- The Bible section links to the Good News Translation on Bible Gateway. The translation is copyrighted, so its text is not copied into this repository.
- Private Supabase Storage and row-level security protect member-only content and documents.

## Connect Supabase

The site is a static GitHub Pages frontend backed by Supabase. Authentication and private content remain disabled until a Supabase project is configured.

1. Create a Supabase project and copy its Project URL and public/anon key.
2. Edit `supabase-config.js` and replace both placeholders. The anon key is designed to be public; never put a service-role key in this file.
3. In the Supabase SQL Editor, run `supabase/schema.sql`.
4. In Supabase Authentication settings, enable phone sign-in, configure an SMS provider, and use a short-lived OTP template containing `{{ .Code }}`. Set the allowed redirect URL to your GitHub Pages site.
5. Install the Supabase CLI and link this repository to your project. Deploy the member-check function:

   ```sh
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase secrets set SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY
   supabase functions deploy request-member-otp
   ```

   Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to deployed functions. The service-role key must stay server-side.
6. Before the first admin login, add the administrator's phone number as a member in the SQL Editor, using international E.164 format:

   ```sql
   insert into public.member_registry (phone, full_name)
   values ('+15551234567', 'Church Administrator');
   ```

   Sign in through the website with that number and complete SMS verification. Then grant that account the admin role in the SQL Editor:

   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'admin'
   from auth.users
   where phone = '+15551234567'
   on conflict (user_id) do update set role = excluded.role;
   ```

   Refresh the website after granting the role to open the administrator dashboard.
7. Enable GitHub Pages for this repository with **GitHub Actions** as the build source. The workflow in `.github/workflows/pages.yml` deploys the static site on pushes to `main`.

Administrators can add the remaining members after signing in. Use full international phone numbers such as `+15551234567`. Scheduled content becomes available to members at its publication time. Uploaded PDFs are private and delivered as short-lived signed download links.

## Local preview

Open `index.html` for the disconnected landing page, or serve the repository root locally:

```sh
python3 -m http.server 8000
```

For sign-in, content uploads, or member pages, complete the Supabase setup above and open the site from an allowed HTTPS origin.

## Privacy and limitations

Member phone numbers are personal information. The administrator is responsible for collecting consent, controlling who receives access, and keeping the Supabase project secure. SMS sign-in requires a configured provider and may incur charges. GitHub Pages hosts only the public frontend; member data and PDFs are stored in Supabase. This site does not bundle the Good News Bible text.
