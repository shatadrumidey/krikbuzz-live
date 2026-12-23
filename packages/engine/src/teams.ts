import type { Teams } from "./types.js";

/** Invented teams and players. Any resemblance to real people is by accident. */
export const DEFAULT_TEAMS: Teams = [
  {
    name: "Patna Pythons",
    players: [
      "R. Atkins", "A. Brooks", "K. Dalton", "S. Foster", "D. Walker", "V. Mitchell",
      "M. Parker", "P. Bennett", "T. Collins", "N. Hughes", "H. Warren",
    ],
    bowlers: [10, 9, 8, 7, 6, 5],
  },
  {
    name: "Mumbai Monsoons",
    players: [
      "J. Sullivan", "S. Dawson", "Y. Gibson", "O. Cooper", "L. Fisher", "C. Powell",
      "B. Hanson", "G. Bishop", "F. Lawson", "U. Kendall", "Z. Preston",
    ],
    bowlers: [10, 9, 8, 7, 6, 5],
  },
];
