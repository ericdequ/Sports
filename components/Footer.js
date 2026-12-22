import Link from 'next/link'
import siteMetadata from '@/data/siteMetadata'
import SocialIcon from '@/components/social-icons'

export default function Footer() {
  return (
    <footer>
      <div className="mt-16 flex flex-col items-center">
        <div className="mb-3 flex space-x-4">
          <SocialIcon kind="mail" href={`mailto:${siteMetadata.email}`} size="6" />
          <SocialIcon kind="github" href={siteMetadata.github} size="6" />
          <SocialIcon kind="facebook" href={siteMetadata.facebook} size="6" />
          <SocialIcon kind="youtube" href={siteMetadata.youtube} size="6" />
          <SocialIcon kind="linkedin" href={siteMetadata.linkedin} size="6" />
          <SocialIcon kind="twitter" href={siteMetadata.twitter} size="6" />
        </div>
        <div className="mb-2 flex space-x-2 text-sm text-gray-500 dark:text-gray-400">
          <div>{siteMetadata.author}</div>
          <div>{` • `}</div>
          <div>{`© ${new Date().getFullYear()}`}</div>
          <div>{` • `}</div>
          <Link href="/">{siteMetadata.title}</Link>
        </div>
      </div>
      <details className="mx-auto mb-6 max-w-xl px-4 text-center text-sm text-gray-700 dark:text-gray-200">
        <summary className="cursor-pointer underline">Cookies and browser storage</summary>
        <p className="mt-2">
          Your browser remembers your theme on this device until you clear site data. We removed
          automatic analytics tags. Previously stored cookies may remain until they expire or you
          clear them in your browser. Embedded media and comments stay off until you choose to load
          each item. Unloading stops the display but does not erase data the provider already
          received.
        </p>
      </details>
    </footer>
  )
}
