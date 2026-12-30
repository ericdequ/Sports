import siteMetadata from '../data/siteMetadata'
import { webImageUrl } from './web-images'

export default function webImageLoader({ src, width }) {
  return webImageUrl(src, width, siteMetadata.siteUrl)
}
