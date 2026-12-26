export const PHOTO_PAGE = "https://commons.wikimedia.org/wiki/File:Smog_over_Almaty.jpg";
export const PHOTO_LICENCE = "https://creativecommons.org/licenses/by/3.0/";

/** The credit the licence asks for, word for word and in English in every language. */
export function PhotoCredit() {
  return (
    <span lang="en">
      <a href={PHOTO_PAGE}>Smog over Almaty</a>, 12 January 2014. Photo: Igors Jefimovs,{" "}
      <a href={PHOTO_LICENCE} rel="license">CC BY 3.0</a>, via Wikimedia Commons
    </span>
  );
}
