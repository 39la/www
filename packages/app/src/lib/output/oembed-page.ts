import { pageViewModel, type PageEntry } from "../content/pages";
import { pageOgPath } from "../og";
import { absoluteUrl } from "../site";
import { oembedBase, type OembedResponse } from "./oembed";

/** コンテンツページの oEmbed。 */
export function pageOembed(entry: PageEntry): OembedResponse {
  return {
    ...oembedBase(),
    title: pageViewModel(entry).title,
    thumbnail_url: absoluteUrl(pageOgPath(entry)),
  };
}
