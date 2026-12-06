/**
 * The in-game playlist: mass and swag tracks from Tamil, Telugu and Kannada cinema, songs and
 * BGMs. Every entry is the label's or studio's own upload on YouTube, checked to allow embedding
 * (YouTube oEmbed: channel and title verified). If one is taken down, the player skips it.
 */
export type Lang = "Tamil" | "Telugu" | "Kannada";
export type MassTrack = { id: string; title: string; film: string; lang: Lang; bgm?: boolean; channel: string };

export const LANGS: Lang[] = ["Tamil", "Telugu", "Kannada"];

export const MASS_TRACKS: MassTrack[] = [
  // Tamil
  { id: "fRD_3vJagxk", title: "Vaathi Coming", film: "Master", lang: "Tamil", channel: "Sony Music South" },
  { id: "gB2zKZxESTg", title: "Hukum – Thalaivar Alappara", film: "Jailer", lang: "Tamil", channel: "Sun TV" },
  { id: "IqwIOlhfCak", title: "Badass", film: "Leo", lang: "Tamil", channel: "Sony Music South" },
  { id: "aoi11BdfpoM", title: "Once Upon a Time", film: "Vikram", lang: "Tamil", channel: "Sony Music South" },
  { id: "rBLCjz8as0E", title: "Rolex Theme", film: "Vikram", lang: "Tamil", bgm: true, channel: "Sony Music South" },
  // Telugu
  { id: "4_eEgJhsBMo", title: "Naatu Naatu", film: "RRR", lang: "Telugu", channel: "T-Series Telugu" },
  { id: "EdvydlHCViY", title: "Pushpa Pushpa", film: "Pushpa 2: The Rule", lang: "Telugu", channel: "T-Series Telugu" },
  { id: "gh3FyLT7WVg", title: "Kurchi Madathapetti", film: "Guntur Kaaram", lang: "Telugu", channel: "Aditya Music" },
  { id: "2n7lsBRfmA0", title: "Sooreede", film: "Salaar", lang: "Telugu", channel: "Hombale Films" },
  { id: "I7842NNDSlw", title: "Fear Theme", film: "Devara: Part 1", lang: "Telugu", bgm: true, channel: "T-Series Telugu" },
  // Kannada
  { id: "42vgx97trM4", title: "Salaam Rocky Bhai", film: "KGF: Chapter 1", lang: "Kannada", channel: "Hombale Films" },
  { id: "pvhr-liomWM", title: "Toofan", film: "KGF: Chapter 2", lang: "Kannada", channel: "T-Series Kannada" },
  { id: "kwa9JRcqKeE", title: "Sulthana", film: "KGF: Chapter 2", lang: "Kannada", channel: "T-Series Kannada" },
  { id: "m-5ck3BuT1o", title: "Varaha Roopam", film: "Kantara", lang: "Kannada", channel: "Hombale Films" },
  { id: "DkCJmFhzXeE", title: "Ra Ra Rakkamma", film: "Vikrant Rona", lang: "Kannada", channel: "T-Series Kannada" },
];
