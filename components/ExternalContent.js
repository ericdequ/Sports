import { useState } from 'react'

// Nothing from another company loads until the reader presses the button.
// One decision per mounted item; it is never stored or shared across providers.
export default function ExternalContent({ provider, label, children }) {
  const [on, setOn] = useState(false)
  const button = 'rounded-md border border-current px-3 py-2 text-sm font-medium underline'

  return (
    <div className="my-5 text-center text-sm text-gray-700 dark:text-gray-200">
      <button type="button" className={button} title={provider} onClick={() => setOn(!on)}>
        {on ? `Hide ${label}` : `Load ${label}`}
      </button>
      {on && children}
    </div>
  )
}
