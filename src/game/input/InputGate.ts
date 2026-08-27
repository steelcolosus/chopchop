/**
 * Centralized input gating for all game states.
 * Both scenes and the menu layer ask this single helper whether
 * chopping / power-up use is currently allowed, so overlay/state
 * bugs can't happen in one place only.
 */

export type UiState =
  | 'menu'        // main menu overlay visible
  | 'lobby'       // duel lobby open
  | 'countdown'   // duel countdown overlay visible
  | 'singleStart' // single-player "tap to start" overlay visible
  | 'singleOver'  // single-player game-over overlay visible
  | 'duelResult'  // duel victory/defeat overlay visible
  | 'playing'     // actively chopping (either mode)
  | 'unknown';

export const InputGate = {
  /** Is the user typing in a text field? */
  isTyping(): boolean {
    const el = document.activeElement as HTMLElement | null;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  },

  isHidden(id: string): boolean {
    const el = document.getElementById(id);
    return !el || el.classList.contains('hidden');
  },

  /** Compute the current UI state from the DOM (single source of truth). */
  getUiState(): UiState {
    if (!InputGate.isHidden('menu-overlay')) return 'menu';
    if (!InputGate.isHidden('duel-lobby')) return 'lobby';
    if (!InputGate.isHidden('duel-countdown')) return 'countdown';
    if (!InputGate.isHidden('duel-result')) return 'duelResult';
    if (!InputGate.isHidden('game-over-overlay')) return 'singleOver';
    if (!InputGate.isHidden('start-overlay')) return 'singleStart';
    return 'playing';
  },

  /** Can the player chop right now? */
  canChop(): boolean {
    if (InputGate.isTyping()) return false;
    return InputGate.getUiState() === 'playing';
  },

  /** Can the player activate the power-up (Space / tap slot)? */
  canUsePowerUp(): boolean {
    if (InputGate.isTyping()) return false;
    return InputGate.getUiState() === 'playing';
  },

  /** Should gameplay simulation (timer etc.) run right now? */
  canSimulate(): boolean {
    const s = InputGate.getUiState();
    return s === 'playing' || s === 'singleOver' || s === 'duelResult';
  },
};
