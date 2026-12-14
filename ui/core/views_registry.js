import { playPauseSvg, winControlsHtml } from "./view_helpers.js";
import { renderVideoOrLive } from "../modules/youtube/video_view.js";
import { renderMusic } from "../modules/youtube/music_view.js";
import { renderPlayerView } from "../decks/player_view.js";
import { renderDiscord } from "../modules/discord/view.js";
import { renderGemini } from "../modules/gemini/view.js";
import { renderWeb } from "../modules/web/view.js";
import { renderMusicWatchPartyPanel } from "../modules/watchparty/view.js";
import { renderTickets } from "../modules/tickets/view.js";

const SP = (window.SP = window.SP || {});
SP.playPauseSvg = playPauseSvg;
SP.views = {
  winControlsHtml,
  renderVideoOrLive,
  renderMusic,
  renderPlayerView,
  renderDiscord,
  renderGemini,
  renderWeb,
  renderMusicWatchPartyPanel,
  renderTickets,
};
