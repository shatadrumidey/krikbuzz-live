import type { Teams } from "./types.js";

/** Invented teams and players. Any resemblance to real people is by accident. */
export const DEFAULT_TEAMS: Teams = [
  {
    name: "Patna Pythons",
    players: [
      "R. Sinha", "A. Verma", "K. Tiwari", "S. Mahato", "D. Pathak", "V. Jha",
      "M. Kashyap", "P. Rastogi", "T. Bhagat", "N. Chauhan", "H. Yadav",
    ],
    bowlers: [10, 9, 8, 7, 6, 5],
  },
  {
    name: "Mumbai Monsoons",
    players: [
      "J. Kulkarni", "S. Naik", "Y. Gaikwad", "O. Desai", "L. Shetty", "C. Parab",
      "B. Salvi", "G. Pawar", "F. Mhatre", "U. Sawant", "Z. Bhosale",
    ],
    bowlers: [10, 9, 8, 7, 6, 5],
  },
];
