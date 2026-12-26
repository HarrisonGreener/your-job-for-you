// Sorts finished and waiting work into folders by what it is about. It's done here, not by ChatGPT, so it costs nothing and always gives the same answer.
export const SUBJECTS = {
  'English Literature': /\b(english lit(erature)?|literature|poe(m|ms|try|t|ts)|shakespeare|macbeth|hamlet|othello|romeo|frankenstein|inspector calls|christmas carol|jekyll|gatsby|streetcar|novels?|playwright|drama texts?)\b/gi,
  'English Language': /\b(english lang(uage)?|language paper|creative writing|descriptive writing|persuasive|transactional|non-?fiction|grammar|punctuation|spelling|spoken language|creating tension|newspaper article|speech writing)\b/gi,
  History: /\b(history|historical source|world war|cold war|tudors?|medieval|nazi|weimar|industrial revolution|civil rights|treaty of versailles)\b/gi,
  Geography: /\b(geography|rivers?|volcano(es)?|earthquakes?|tectonic|climate change|urbani[sz]ation|coasts?|coastal|ecosystems?|map skills|population pyramid)\b/gi,
  Maths: /\b(maths?|mathematics|algebra|geometry|trigonometry|calculus|fractions?|equations?|statistics)\b/gi,
  Science: /\b(science|biology|chemistry|physics|photosynthesis|atoms?|periodic table|forces|electricity)\b/gi,
  Languages: /\b(mandarin|chinese|malay|tamil|french|spanish|german|japanese|vocab(ulary)? list)\b/gi,
  Computing: /\b(computing|computer science|coding|python|algorithms?)\b/gi,
  Politics: /\b(politics|political ideas|government and politics)\b/gi,
  'Economics and Business': /\b(economics|economy|business studies|(gcse|a-level) business|supply and demand|marketing mix|cash flow)\b/gi,
  Humanities: /\b(humanities|religious studies|philosophy|sociology|psychology)\b/gi,
  'Design and Technology': /\b(design (and|&) technology|design technology|d&t|product design|cad|workshop tools)\b/gi,
  'Performing arts': /\b(performing arts|music|drama|theatre studies|dance|choir|orchestra)\b/gi,
  Art: /\b(art|arts|art and design|fine art|photography|printmaking|sculpture)\b/gi,
  PE: /\b(physical education|sports? science|p\.?e\.?|athletics)\b/gi,
  'Learning support': /\b(learning support|additional needs|special educational needs|dyslexi\w*|dyspraxi\w*|adhd|autis\w*|access arrangements?|reading pen|sen|senco|aen)\b/gi,
  'English support': /\b(english (as an additional )?language support|english as an additional language|additional language|eal|preparatory course|english support)\b/gi,
  'Programmes and skills': /\b(extended project|epq|critical thinking|pshe|pshme|presentation skills|entrepreneurship)\b/gi,
  'Clubs and events': /\b(clubs?|after-school activit(y|ies)|co-?curriculars?|ccas?|duke of edinburgh|dofe|debating|olympiad)\b/gi,
};
export const GENERAL = 'General';
export const FOLDERS = [...Object.keys(SUBJECTS), GENERAL];

export const best = text => {
  const scores = Object.entries(SUBJECTS).map(([name, words]) => [name, text.match(words)?.length ?? 0]).sort((a, b) => b[1] - a[1]);
  return scores[0][1] > 0 ? scores[0][0] : null;
};
/** Looks at the named course first, then the title, then everything else. A folder chosen by the user always wins. */
export const folderOf = i => i.meta.folder ?? best(i.meta.course ?? '') ?? best(i.title) ?? best(`${i.summary}\n${i.source?.split('\n').slice(0, 4).join('\n') ?? ''}`) ?? GENERAL;
