/**
 * The note builders turn-request.ts calls, each behind its own catch (turn-note-guard.ts): one that
 * throws gives '' (or []) and the turn goes on without that note. Those marked IDENTITY are about
 * who is speaking or what may be shared: when one fails the turn carries the unverified-speaker
 * default (#3077). Only those marked SAFE ride an unverified turn: the 7 named in
 * turn-note-guard.ts; any other builder is dropped there, a new one included (#3091). Same names
 * and signatures as the originals, so call sites read as before.
 */

import { worldNowNote as raw_worldNowNote } from '../shared/world-now.js';
import { confirmedActionNote as raw_confirmedActionNote } from '../../tools/domains/communication/outreach/outreach-confirm.js';
import { tuneTurnNote as raw_tuneTurnNote } from './named-tune-note.js';
import { minorCareNote as raw_minorCareNote } from '../../utils/minor-care.js';
import { sexualBoundaryNote as raw_sexualBoundaryNote } from './sexual-boundary.js';
import { realityGroundingNote as raw_realityGroundingNote } from '../../services/safety/index.js';
import { callerTurnsOf } from './happy-exits.js';
import {
  inReturningCallerFlow as raw_inReturningCallerFlow,
  returningCallerTurnNote as raw_returningCallerTurnNote,
} from '../../services/identity/returning-caller.js';
import { firstCallNote as raw_firstCallNote } from './first-call-rapport.js';
import { roomGuestsNote as raw_roomGuestsNote } from './room-guests.js';
import { nameCorrectionNote as raw_nameCorrectionNote } from './name-correction.js';
import { callMeNote as raw_callMeNote } from './call-me-note.js';
import { teammateIdentityNote as raw_teammateIdentityNote } from './teammate-identity.js';
import {
  aliasNoteFor as raw_aliasNoteFor,
  teamStatusNote as raw_teamStatusNote,
} from '../../tools/handoff/locked-teammates.js';
import { heardTeammateNote as raw_heardTeammateNote } from '../../tools/handoff/teammate-names.js';
import { correctionNotesFor as raw_correctionNotesFor } from './correction-repair.js';
import { gameTurnNote as raw_gameTurnNote } from '../../services/games/call-game-state.js';
import { quirkTurnNote as raw_quirkTurnNote } from './quirk-note.js';
import { porchLightNote as raw_porchLightNote } from './porch-light.js';
import { beatNote as raw_beatNote } from './personal-beats.js';
import { teamByNeedNote as raw_teamByNeedNote } from '../../tools/handoff/team-by-need-note.js';
import { chiefOfStaffNote as raw_chiefOfStaffNote } from '../../tools/handoff/chief-of-staff-note.js';
import { friendNotes as raw_friendNotes } from './friend-tease.js';
import {
  internalsTurn as raw_internalsTurn,
  internalsNote as raw_internalsNote,
} from './no-invented-internals.js';
import { withLiveData as raw_withLiveData } from './turn-shape.js';
import { personaVoiceNote as raw_personaVoiceNote } from './persona-voice.js';
import { attunementNote as raw_attunementNote } from './turn-attunement.js';
import { newsNote as raw_newsNote } from './turn-toward-bids.js';
import { callerSetsDepthNote as raw_callerSetsDepthNote } from './caller-sets-depth.js';
import { repairNoteFor as raw_repairNoteFor } from './repair-check.js';
import { formatNotes as raw_formatNotes } from './notes-before-words.js';
import { listeningNotes as raw_listeningNotes } from './listen-first-turn.js';
import { ferniStateStays as raw_ferniStateTurn } from './self-share-stays.js'; // SELF_SHARE_STAYS
import { styleFor as raw_styleFor } from './turn-request-style.js';
import { noteTurn as raw_noteTurn } from './move-log.js';
import { clearBurstOffer as raw_clearBurstOffer } from './vocal-bursts.js';
import {
  noteReminder as raw_noteReminder,
  noteToldNote as raw_noteToldNote,
} from '../shared/turn-receipt-session.js';
import { guarded, IDENTITY, IDENTITY_SAFE, SAFE } from './turn-note-guard.js';

export const worldNowNote = guarded('worldNow', raw_worldNowNote, '', IDENTITY);
export const confirmedActionNote = guarded(
  'confirmedAction',
  raw_confirmedActionNote,
  '',
  IDENTITY
);
export const tuneTurnNote = guarded('namedTune', raw_tuneTurnNote, '', IDENTITY);
export const minorCareNote = guarded('minorCare', raw_minorCareNote, '', IDENTITY_SAFE);
export const sexualBoundaryNote = guarded(
  'sexualBoundary',
  raw_sexualBoundaryNote,
  '',
  IDENTITY_SAFE
);
const realityGroundingNote = guarded('realityGrounding', raw_realityGroundingNote, '');
export const inReturningCallerFlow = guarded(
  'returningFlow',
  raw_inReturningCallerFlow,
  true,
  IDENTITY_SAFE
);
export const returningCallerTurnNote = guarded(
  'returningCaller',
  raw_returningCallerTurnNote,
  '',
  IDENTITY
);
export const firstCallNote = guarded('firstCall', raw_firstCallNote, '', IDENTITY);
export const roomGuestsNote = guarded('roomGuests', raw_roomGuestsNote, '', IDENTITY);
export const nameCorrectionNote = guarded('nameCorrection', raw_nameCorrectionNote, '', IDENTITY);
export const callMeNote = guarded('callMe', raw_callMeNote, '', IDENTITY);
export const teammateIdentityNote = guarded('teammateIdentity', raw_teammateIdentityNote, '', SAFE);
export const aliasNoteFor = guarded('aliasNote', raw_aliasNoteFor, false);
export const teamStatusNote = guarded('teamStatus', raw_teamStatusNote, '');
export const heardTeammateNote = guarded('heardTeammate', raw_heardTeammateNote, '');
export const correctionNotesFor = guarded('corrections', raw_correctionNotesFor, '');
export const gameTurnNote = guarded('gameTurn', raw_gameTurnNote, '');
export const quirkTurnNote = guarded('quirk', raw_quirkTurnNote, '');
export const porchLightNote = guarded('porchLight', raw_porchLightNote, '');
export const beatNote = guarded('beat', raw_beatNote, '');
export const teamByNeedNote = guarded('teamByNeed', raw_teamByNeedNote, '');
export const chiefOfStaffNote = guarded('chiefOfStaff', raw_chiefOfStaffNote, '');
const guardedFriendNotes = guarded('friends', raw_friendNotes, [] as string[]);
export const friendNotes = (
  chatCtx: Parameters<typeof raw_friendNotes>[0],
  session: Parameters<typeof raw_friendNotes>[1],
  words: string,
  careful = false
): string[] => {
  const grounding = realityGroundingNote(words, {
    earlier: callerTurnsOf(chatCtx).slice(0, -1),
    careful,
  });
  return [
    ...(grounding ? [grounding] : []),
    ...guardedFriendNotes(chatCtx, session, words, careful),
  ];
};
export const internalsTurn = guarded('internalsTurn', raw_internalsTurn, '' as const);
export const internalsNote = guarded('internals', raw_internalsNote, '');
export const withLiveData = guarded('liveData', raw_withLiveData, ['', '']);
export const personaVoiceNote = guarded('personaVoice', raw_personaVoiceNote, '', SAFE);
export const attunementNote = guarded('attunement', raw_attunementNote, '');
export const newsNote = guarded('news', raw_newsNote, '');
export const callerSetsDepthNote = guarded('callerSetsDepth', raw_callerSetsDepthNote, '');
export const repairNoteFor = guarded('repair', raw_repairNoteFor, '');
export const formatNotes = guarded('directorNotes', raw_formatNotes, '');
export const listeningNotes = guarded('listening', raw_listeningNotes, [] as string[]);
export const ferniStateTurn = guarded(
  'ferniState',
  raw_ferniStateTurn,
  { note: '', last: '' },
  SAFE
);
export const styleFor = guarded('style', raw_styleFor, { text: '' }, SAFE);
export const noteTurn = guarded('moveLog', raw_noteTurn, undefined);
export const clearBurstOffer = guarded('burstOffer', raw_clearBurstOffer, undefined);
export const noteReminder = guarded('receipt', raw_noteReminder, undefined);
export const noteToldNote = guarded('receipt', raw_noteToldNote, undefined);
