// SMA-147: on /newsletter/unsubscribe the article layer slot is empty — navigating there from a layer closes it.
// (One empty page per site route, not a catch-all: a catch-all in this slot claims every path for
// the site layout, /admin included.)
export default function NoLayer() {
  return null;
}
