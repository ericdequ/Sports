import ExternalContent from './ExternalContent'

export default function ResponsiveIframe({
  title = 'Embedded content',
  src,
  className = '',
  ...props
}) {
  let url
  try {
    url = new URL(src)
    if (url.protocol !== 'https:' || url.username || url.password) return null
  } catch {
    return null
  }

  return (
    <ExternalContent key={url.href} provider={url.hostname} label="media">
      <div className="my-8 overflow-hidden rounded-lg border border-gray-200 bg-gray-100 shadow-sm dark:border-gray-700 dark:bg-gray-900">
        <div className="aspect-video w-full">
          <iframe
            {...props}
            src={url.href}
            title={title}
            className={`h-full w-full ${className}`.trim()}
            loading="lazy"
            referrerPolicy="no-referrer"
            allowFullScreen
          />
        </div>
      </div>
    </ExternalContent>
  )
}
