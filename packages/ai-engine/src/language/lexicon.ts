/**
 * Lexicons for Latin-script language scoring. Banglish = Bangla written in Latin letters.
 * Weights: 2 = strong marker (rarely an English word), 1 = weaker / ambiguous.
 * Tuned against tools/embedding-eval/data/queries.jsonl; extend from real conversations.
 */
export const BANGLISH_WEIGHTS: Record<string, number> = {};
const strong = `ami amra amar amader apni apnara apnar apnader tumi tomar tomra tomader se shey tara tader
  ki kivabe kibhabe kemne keno kothay kothai kotha kobe koto kto koyta koita kon konta kono kichu kicu
  ache ase achhe asen achen nai nei hobe hbe hoy hoi hoise hoyeche hoyse hocche hosse
  korte korbo korben korun kori kore korsi korechi korchi korlam koren korbe korle
  chai chaai lagbe lagbo lage pabo paben pai pawa paowa pawya dite diben dibo dao den deya dewa diye
  jabe jay jaben jabo jete ashbe ashben asbe pathan pathaben pathabo pathiye
  valo bhalo kharap sundor shundor besi beshi kom onek ektu ekta ekti duita dui tin char
  gula gulo guli shob sob shobai sobai keu kauke ekhon akhon ajke aj kalke porshu
  jodi tahole tobe kintu naki nahole othoba abar arekta arek
  dhonnobad dhonyobad shuvo suvo bhai vai apu bhaiya vaiya
  taka tk daam dam doikkhon dokan kinbo kinte kinben bikri
  parben parbo pari paren parbe janaben janan janabo bolen bolben bolun dekhan dekhte
  hajar hazar takar pochondo posondo cholche choltese komano kombe bochor bochorer baccha bacchar dhakar
  ekhane okhane hole hoile hote kora pete upor onno dame ashle thake khola
  theke jonno jnno shathe sathe moddhe niche upore pore age`;
const weak = `na ta ti te ke ei oi o e er ar ba r`;
for (const w of strong.split(/\s+/).filter(Boolean)) BANGLISH_WEIGHTS[w] = 2;
for (const w of weak.split(/\s+/).filter(Boolean)) BANGLISH_WEIGHTS[w] ??= 0.5;
// Words that are also common English words: downgrade so English text isn't misread.
// 'ache' stays strong: in Banglish it ends most availability questions ("available ache?").
for (const w of ['dam', 'pore', 'age', 'kore', 'tin', 'char', 'den', 'pai', 'jay', 'se', 'kon', 'ase', 'bolen', 'hole', 'dame', 'din'])
  BANGLISH_WEIGHTS[w] = 1;

export const ENGLISH_STOPWORDS = new Set(
  `the a an is are was were be been am do does did of to in on at for from with by about into over
   and or but if then than so not no yes you your yours i me my mine we our us it its this that these those
   what which who whom whose how where when why can could would should will shall may might must
   have has had there here any some all each more most other such only own same very just also please`
    .split(/\s+/)
    .filter(Boolean),
);

/**
 * Topic words used in both English and Banglish messages ("delivery charge koto").
 * They are NOT evidence of English.
 */
export const SHARED_TOPIC_WORDS = new Set(
  `price cost available delivery order shipping return refund size color colour stock open close hours
   charge payment product shirt course class fee fees offer discount online branch admission`.split(/\s+/).filter(Boolean),
);
