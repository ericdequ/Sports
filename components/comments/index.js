import siteMetadata from '@/data/siteMetadata'
import dynamic from 'next/dynamic'
import ExternalContent from '../ExternalContent'

const UtterancesComponent = dynamic(
  () => {
    return import('@/components/comments/Utterances')
  },
  { ssr: false }
)
const GiscusComponent = dynamic(
  () => {
    return import('@/components/comments/Giscus')
  },
  { ssr: false }
)
const DisqusComponent = dynamic(
  () => {
    return import('@/components/comments/Disqus')
  },
  { ssr: false }
)

const hasValue = (value) => typeof value === 'string' && value.trim().length > 0

const Comments = ({ frontMatter }) => {
  const comment = siteMetadata?.comment
  if (!comment || Object.keys(comment).length === 0) return <></>

  const giscusConfig = comment.giscusConfig || {}
  const utterancesConfig = comment.utterancesConfig || {}
  const hasGiscusConfig =
    hasValue(giscusConfig.repo) &&
    hasValue(giscusConfig.repositoryId) &&
    hasValue(giscusConfig.category) &&
    hasValue(giscusConfig.categoryId)
  const hasUtterancesConfig =
    hasValue(utterancesConfig.repo) && hasValue(utterancesConfig.issueTerm)
  const provider = comment.provider

  const useGiscus = provider === 'giscus' && hasGiscusConfig
  const useUtterances =
    !useGiscus && (provider === 'giscus' || provider === 'utterances') && hasUtterancesConfig
  const service = useGiscus
    ? 'Giscus and GitHub'
    : useUtterances
    ? 'Utterances and GitHub'
    : 'Disqus'
  if (!useGiscus && !useUtterances && provider !== 'disqus') return null

  return (
    <div id="comment">
      <ExternalContent key={service + ':' + frontMatter?.slug} provider={service} label="comments">
        {useGiscus && <GiscusComponent />}
        {useUtterances && <UtterancesComponent />}
        {provider === 'disqus' && <DisqusComponent frontMatter={frontMatter} />}
      </ExternalContent>
    </div>
  )
}

export default Comments
