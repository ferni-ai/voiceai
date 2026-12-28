import { GAME_BOARD_STYLES } from "./styles.js";
import { GAME_BOARD_STYLES_2 } from "./styles-2.js";

export function getGameBoardStyles(): string {
  return [
    GAME_BOARD_STYLES,
    GAME_BOARD_STYLES_2,
  ].join("\n");
}
