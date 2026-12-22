import { useState } from 'react'

// One decision per mounted item. Never store consent or share it across providers.
export default function ExternalContent({ provider, label, children }) {
  const [choice, setChoice] = useState('off')
  const button = 'rounded-md border border-current px-3 py-2 text-sm font-medium underline'

  return (
    <div className="my-5 text-center text-sm text-gray-700 dark:text-gray-200">
      {choice === 'on' ? (
        <>
          <button type="button" className={button} onClick={() => setChoice('off')}>
            Unload {label}
          </button>
          {children}
        </>
      ) : choice === 'blocked' ? (
        <button type="button" className={button} onClick={() => setChoice('off')}>
          {label} blocked · Change choice
        </button>
      ) : (
        <>
          <p className="mx-auto mb-3 max-w-lg">
            Loading {label} shares your IP address and browser details with {provider}.
            The provider may use cookies or local storage for playback, sign-in or analytics.
            Your choice applies only to this item.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <button type="button" className={button} onClick={() => setChoice('blocked')}>
              Keep blocked
            </button>
            <button type="button" className={button} onClick={() => setChoice('on')}>
              Load {label}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
