/** Everyone whose work is in the game, for the Credits sheet in a city and in the Hall of Realms. */
export function creditsHtml() {
  const part = (head: string, lines: [string, string][]) => `<div class="sgroup"><div class="slab"><span>${head}</span></div><div class="credits">${lines.map(([a, b]) => `<p><b>${a}</b><span>${b}</span></p>`).join('')}</div></div>`;
  return `<div class="crhead"><b>Realmforge</b><p class="hint">A free city builder of the high-fantasy realms.</p></div>
      ${part('Art', [['Buildings, townsfolk, cards and legends', 'Painted with FLUX.1 [schnell], Black Forest Labs (Apache 2.0)'], ['Icons and frames', 'Drawn for the game']])}
      ${part('Music', [['The Old Tower Inn and King’s Feast', 'RandomMind (CC0)'], ['Soft Mysterious Harp Loop', 'VWolfdog (CC-BY 3.0)'], ['Night Town', 'Angus Macnaughton (CC-BY 4.0)'], ['Throne Room', 'Of Far Different Nature (CC-BY 4.0)'], ['The March upon the Red Mountain', 'HitCtrl (CC-BY 3.0)'], ['Orcs Victorious', 'Bobjt (CC0)'], ['War: Humans March', 'Bobjt and tridentkeep (CC-BY 3.0)'], ['The Great Sea, World of Magic, Fate and Fortune, Into The Wilds', 'Scott Buckley, scottbuckley.com.au (CC-BY 4.0)']])}
      ${part('Sound', [['Effects and ambience', 'SFXMint CC0 Sound Effects (CC0 1.0)'], ['Sword clashes', 'StarNinjas, OpenGameArt (CC0 1.0)'], ['Button taps and toggles', 'SFX Kit by Wyzowl (CC0 1.0)']])}
      ${part('Type', [['Cinzel and Cinzel Decorative', 'Natanael Gama (SIL Open Font License)'], ['Cormorant Garamond', 'Christian Thalmann (SIL Open Font License)'], ['Alegreya Sans', 'Huerta Tipográfica (SIL Open Font License)']])}
      ${part('Built with', [['PixiJS', 'MIT License'], ['Vite and TypeScript', 'MIT and Apache 2.0'], ['Saves', 'Cloudflare Workers and D1']])}`;
}
