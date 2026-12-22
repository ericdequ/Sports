import Link from 'next/link'
import siteMetadata from '@/data/siteMetadata'
import { PageSEO } from '@/components/SEO'

// Keep this page true to the code. scripts/privacy-page.test.cjs fails when the
// page, its footer link or the cookies section goes missing.
const SECTIONS = [
  {
    heading: 'What this site collects',
    body: [
      'You can read everything here without an account. We do not ask for your name or your email address.',
      'This site does not use analytics, advertising or tracking pixels.',
      'Like every website, the company that hosts this one (Vercel) receives your IP address and the address of each page you open, so it can send the page to you.',
    ],
  },
  {
    id: 'cookies',
    heading: 'Cookies and browser storage',
    body: [
      'This site sets no cookies of its own. Your browser remembers your light or dark theme on your device until you clear site data.',
      'Comments are provided by giscus, which uses GitHub. They stay off until you choose to load them. When you load them, GitHub receives your IP address and may set its own cookies.',
      'Videos, players and other content from another company stay off until you choose to load each one. When you load one, that company receives your IP address and may set its own cookies.',
      'The map page draws its background with map tiles from OpenFreeMap. When you open the map, OpenFreeMap receives your IP address.',
      'You can clear or block cookies and site data in your browser settings. Analytics tags were removed from this site; cookies they stored earlier may remain until they expire or you clear them.',
    ],
  },
  {
    heading: 'Links to other sites',
    body: [
      'Articles link to other websites. Those sites have their own privacy rules, and this page does not cover them.',
    ],
  },
]

export default function Privacy() {
  return (
    <>
      <PageSEO
        title={`Privacy and cookies - ${siteMetadata.title}`}
        description={`What ${siteMetadata.title} keeps in your browser and which companies receive information when you use it.`}
      />
      <article className="prose max-w-none pb-8 pt-6 dark:prose-dark">
        <h1>Privacy and cookies</h1>
        {SECTIONS.map(({ id, heading, body }) => (
          <section key={heading}>
            <h2 id={id}>{heading}</h2>
            {body.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </section>
        ))}
        <section>
          <h2>Contact</h2>
          <p>
            Questions about this page: <a href={`mailto:${siteMetadata.email}`}>email us</a>. Back
            to the <Link href="/">home page</Link>.
          </p>
        </section>
      </article>
    </>
  )
}
