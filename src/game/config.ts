import Phaser from 'phaser';
import { GameScene } from './scenes/GameScene';
import { DuelScene } from './scenes/DuelScene';
import { GAME_WIDTH, GAME_HEIGHT } from './constants';

export { GAME_WIDTH, GAME_HEIGHT, TREE_WIDTH, SEGMENT_HEIGHT } from './constants';

export function createGameConfig(parent: HTMLElement): Phaser.Types.Core.GameConfig {
  return {
    type: Phaser.AUTO,
    width: GAME_WIDTH,
    height: GAME_HEIGHT,
    parent,
    backgroundColor: '#87CEEB',
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: GAME_WIDTH,
      height: GAME_HEIGHT,
    },
    render: {
      antialias: true,
      pixelArt: false,
    },
    scene: [GameScene, DuelScene],
    input: {
      touch: true,
    },
  };
}
