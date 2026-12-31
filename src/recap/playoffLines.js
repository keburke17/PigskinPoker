/* Every line the Grab Bag - Playoffs write-up can say that the weekly recap cannot (Scott,
 * 2026-12-30: "the same format as the season and weekly with the humor"). A knockout game
 * has no standings, so the finish, the next step and the jabs are its own; the player jokes
 * come from lines.js, through the filter at the bottom.
 *
 * {score} is this round's points, {total} both rounds' when the scores carried over. {place}
 * of {of} is the round; {all} is the whole league. {gap} is the distance to the cut and
 * {line} the team on the other side of it. Never "Super Bowl", and never the NFL's name for
 * the game. Adding lines is safe and is the whole upkeep.
 */

/* ------------------------------------------------------------- headlines -- */

export const HEADLINES = {
  champion: [
    "Champions. Say It Slowly.",
    "Last Team Standing",
    "Somebody Get a Trophy Case",
    "The Whole Thing. You Won the Whole Thing.",
    "Confetti Everywhere",
  ],
  runnerup: [
    "Silver. Shiny, but Silver.",
    "One Win From the Trophy",
    "So Close You Could Read the Engraving",
    "Second Place Gets a Firm Handshake",
    "The Confetti Was for Somebody Else",
  ],
  top: [
    "Best in Show",
    "Everybody Else Was Playing for Second",
    "The Team to Beat",
    "Top of the Heap",
    "Show-Offs",
    "Kicked the Door In",
    "Did Not Come to Make Friends",
    "The League Is Scared of You",
  ],
  through: [
    "Survive and Advance",
    "Still Dancing",
    "Through. Don't Ask How.",
    "Unpack the Bags",
    "Another Round, Please",
    "The Bus Has Room for You",
    "Not Dead Yet",
    "Moving On, Chin Up",
    "Cancel the Vacation Plans",
    "Live to Set a Lineup Another Day",
    "Punched the Ticket",
    "One More for the Road",
    "Safe, and Slightly Smug",
    "They Tried. You're Still Here.",
    "Room at the Table",
    "Nobody Sent You Home",
  ],
  throughClose: [
    "By the Skin of Your Teeth",
    "Snuck In the Back Door",
    "Check Your Pulse",
    "Too Close. Way Too Close.",
    "The Last Chopper Out",
    "Breathe. You Made It.",
  ],
  out: [
    "Bounced",
    "Tee Times Available",
    "Here for a Good Time, Not a Long Time",
    "Leave the Keys at the Desk",
    "That's All, Folks",
    "Knocked Out, Not Knocked Down",
    "Exit Interview",
    "The Cut Line Taketh Away",
    "Last One Out, Hit the Lights",
    "Gone, but Not Quietly",
    "Pack Light, It's a Short Trip",
    "Thanks for Coming",
    "The Couch Awaits",
    "Turns Out the Playoffs Are Hard",
    "Season Over. Snacks Remain.",
    "One Bad Weekend",
  ],
  outClose: [
    "So Close. So, So Close.",
    "Lost by an Eyelash",
    "Heartbreak, With Decimals",
    "The Wrong Side of a Photo Finish",
    "First Team Out",
    "That One Is Going to Hurt",
  ],
  carry: [
    "Nobody Goes Home. Yet.",
    "The Warm-Up Lap",
    "A Free Pass, Sort Of",
    "Halfway to Something",
    "To Be Continued",
    "Everybody Lives",
    "Part One of Two",
    "Survived a Round Nobody Could Lose",
    "The Bill Comes Next Round",
    "Bank It and Move On",
  ],
};

/* --------------------------------------------------------------- openers -- */

export const OPENERS = {
  champion: [
    "{score} to {otherScore} over {other}. You were dealt strangers every round and won it all with them.",
    "You beat {other} {score} to {otherScore} in the Championship. That's it. That's the season. You won it.",
    "The final: you {score}, {other} {otherScore}. Nobody left to beat.",
    "{other} put up {otherScore}. You put up {score} and took the trophy home.",
    "{score} points, one trophy, zero humility required. {other} finished on {otherScore}.",
  ],
  runnerup: [
    "{other} beat you {otherScore} to {score} in the Championship. You outlasted everybody but one.",
    "You scored {score} in the final. {other} scored {otherScore}. The math is short and rude.",
    "The Championship went {otherScore} to {score}, and not your way. {other} gets the trophy, you get this.",
    "Second place. {score} for you, {otherScore} for {other}. The view from the podium is still pretty good.",
    "You got all the way to the last game and lost it {otherScore} to {score}. {other} says thanks for playing.",
  ],
  top: [
    "{score} points, the best score of the {round} round. Everybody else was chasing you.",
    "You won the {round} round with {score}. There's no prize for that, but tell people anyway.",
    "1st of {of} with {score}. You didn't survive the {round} round, you ran it.",
    "Nobody in the {round} round scored more than your {score}. Nobody.",
    "{score}. Top of the {round} round, feet up, waiting for the rest.",
    "The high score of the {round} round belongs to you: {score}. Frame it.",
    "{score} points and first place in the {round} round. Try to act like you've been there before.",
    "You put {score} on the board and the {round} round never got close to it. Well, it might have. You still won.",
  ],
  through: [
    "{score} points, {place} of {of}, and you're still in it.",
    "{place} of {of} with {score}. The cut line came down and you were on the right side of it.",
    "You scored {score} in the {round} round and finished {place}. Good enough is good enough.",
    "{score} got you {place} of {of}. Nobody hands out points for style here.",
    "The {round} round is done, you're {place} with {score}, and your season has a pulse.",
    "{place} place, {score} points. You came, you saw, you didn't get sent home.",
    "You needed to not be bad. You scored {score} and came {place}. Mission accomplished.",
    "{score} in the {round} round. That's {place} of {of}, and that's a yes.",
    "Your {score} was {place} of {of}. The other teams can stare all they like, you're through.",
    "{place} of {of}. {score} points. Not a parade, but definitely a ticket.",
    "The {round} round took its best shot. You took {place} with {score} and kept walking.",
    "{score} points and a {place} place finish. The playoffs still have your number, and it's good news.",
    "You rolled out {score} points and landed {place}. Somebody up there likes your roster.",
    "{place} with {score}. Ugly wins and pretty wins both get dealt the next round.",
  ],
  out: [
    "{score} points, {place} of {of}. The {round} round is where it ends.",
    "You scored {score} and finished {place}. The cut line was above you. That's the whole story.",
    "{place} of {of} with {score}. The {round} round thanks you for your participation.",
    "Your season ended on {score} points and {place} place. No flowers, please.",
    "{score} in the {round} round. It needed to be more. It was not more.",
    "The {round} round wanted better than {score}. You came {place}. Drive home safe.",
    "{place} of {of}. {score} points. The random roster giveth, and this time it did not giveth.",
    "You put up {score}, came {place}, and that's a wrap on you.",
    "{score} points got you {place} and a front-row seat for the rest of it.",
    "{place} place in the {round} round with {score}. The bus left without you.",
    "The good news: {score} is a number. The bad news: it was {place} of {of}.",
    "You finished {place} with {score}. Somewhere a tiny violin is warming up.",
    "{score}. {place} of {of}. Knocked out. In that order.",
    "Out in the {round} round: {score} points, {place} place, plenty of excuses available.",
    "{score} was not enough, {place} was not high enough, and the {round} round did not care.",
  ],
  carry: [
    "{score} points, {place} of {of}. Nobody goes home from the {round} round, so call it a head start.",
    "You came {place} with {score} in a round nobody could lose. Congratulations on not losing it.",
    "{place} of {of} with {score}, and nobody was sent home. Everybody gets to keep their excuses.",
    "The {round} round had no cut. You scored {score} and came {place}. It still counts, just not yet.",
    "{score} in the bank. {place} of {of}. The {round} round was only the first half.",
    "You put up {score} for {place} place. In a round with no cut, that's a deposit.",
    "{place} place, {score} points, zero teams eliminated. The calm before the cut.",
    "A {score} for {place} of {of}. Nobody's out, nobody's safe.",
    "{score} points and {place} place in a round with no losers. There will be losers.",
    "The {round} round: {score} points, {place} of {of}, everybody survives. For now.",
  ],
};

/* ------------------------------------------- where it leaves you, after it -- */

export const NEXT = {
  through: [
    "On to the {next} round with {left} teams left.",
    "{left} teams are left and you're one of them. Next up: the {next} round.",
    "See you in the {next} round. {left} teams get to go.",
    "The {next} round is next. {left} of you left, and a brand new 10 for everybody.",
    "Throw this roster away. The {next} round deals you a new one.",
    "Down to {left}. The {next} round is where it gets rude.",
    "You're in the {next} round. Pick your steal like you mean it.",
    "Next stop, the {next} round. {left} teams, no passengers.",
    "{left} teams made the {next} round. You can stop counting, you're in.",
    "New cards next: the {next} round, {left} teams.",
    "The {next} round is waiting, and it only sent {left} invitations.",
    "That buys you a seat in the {next} round. {left} seats, all taken.",
    "Rest up. The {next} round has {left} teams and no mercy.",
    "The {next} round has {left} teams in it and you're not watching from home.",
  ],
  finalist: [
    "You're in the Championship. One team between you and the trophy.",
    "Next: the Championship. You, one opponent, and 1 for 1 steals.",
    "Two teams left. You're one of them. It's the Championship.",
  ],
  out: [
    "You finish {place} of {all}.",
    "Final answer: {place} of {all}.",
    "That's {place} of {all} in the books. Chat stays open for your complaints.",
    "Put it on the wall: {place} of {all}.",
    "Your final place is {place} of {all}. Heckling the teams still playing is free.",
    "{place} of {all}, final. You can still follow along and root against people.",
    "It goes down as {place} of {all}.",
    "Season over, {place} of {all}. The trash talk flag still works.",
    "The record will show {place} of {all}. The record is not kind.",
    "You're done at {place} of {all}. Pick somebody to root against.",
    "That's a {place} place finish out of {all}.",
    "{place} of {all} is where they'll carve your name.",
    "The final word: {place} of {all}.",
    "And that's {place} of {all}. Popcorn's in the kitchen.",
  ],
  carry: [
    "Your {total} comes with you into the {next} round.",
    "You take {total} into the {next} round, where somebody does go home.",
    "The {next} round starts with your {total} already on the board.",
    "Every point of your {total} carries into the {next} round.",
    "Next is the {next} round, and you start it on {total}.",
    "That {total} is yours to keep. The {next} round adds to it.",
    "Both rounds count, so the {next} round picks up at {total}.",
    "Hang on to that {total}. The {next} round is where the cut comes.",
  ],
  champion: [
    "Champion. 1st of {all}.",
    "{all} teams started. One finished on top. Hi.",
    "1st of {all}, and nobody can take it back until next year.",
  ],
  runnerup: [
    "You finish 2nd of {all}.",
    "2nd of {all}. Better than everyone who isn't {other}.",
    "2nd of {all} is still a very good season.",
  ],
};

/* ------------------------------------------------------------ the moments -- */

export const MOMENTS = {
  OUT_CLOSE: [
    "{gap} points. That's what {line} had on you. {gap}.",
    "You missed the cut by {gap}. {line} got the last spot and hasn't stopped smiling.",
    "{line} took the last spot by {gap}. One catch. One. Somewhere it was dropped.",
    "{gap} short of going through. Go ahead, look at your lineup and find it.",
    "The difference between your season and {line}'s is {gap} points.",
    "You were {gap} from {line} and the last spot. That's one first down.",
    "{line} is through and you're not, by {gap}. Football is a game of inches and you were short a few.",
    "{gap} behind {line}. The cut line was close enough to trip over.",
  ],
  THROUGH_CLOSE: [
    "You beat {line} to the last safe spot by {gap}. They will be hearing about it for a year. From you.",
    "{gap} points is all that kept you off {line}'s couch.",
    "{line} missed out by {gap}, and it was your {gap}. Send a card.",
    "The cut line passed {gap} under your feet. Say hi to {line} on the way down.",
    "{gap} more for {line} and this is a very different recap.",
    "You edged {line} by {gap} to stay alive. That's a win. An ugly, sweaty win.",
    "{gap}. That's your whole margin over {line}. Do not look down.",
    "Your season survived by {gap}. {line}'s did not.",
  ],
  TIE_OUT: [
    "Dead level with {line}, and the tiebreaker sent you home. The fine print is undefeated.",
    "You tied {line} for the last spot and lost the tiebreaker. That's the cruelest way out there is.",
    "Same score as {line}. They go through on the tiebreaker, you go to the couch.",
  ],
  TIE_IN: [
    "You tied {line} and went through on the tiebreaker. Thank whoever scored that last touchdown.",
    "Same score as {line}, better tiebreaker. That counts. It all counts.",
    "Level with {line}, saved by the fine print. Always read the fine print.",
  ],
  FINAL_CLOSE_WIN: [
    "You won the Championship by {gap}. {other} will be doing that math until next year.",
    "{gap} points decided the whole thing. You got them. {other} didn't.",
    "By {gap}. You won it all by {gap}. {other} is staring at a wall.",
  ],
  FINAL_CLOSE_LOSS: [
    "{gap} points from the trophy. {other} had them. You didn't.",
    "The Championship came down to {gap}. That's one play in one game, and it went to {other}.",
    "You lost the final by {gap}. We're sorry. Truly. Mostly.",
  ],
  BENCH_THROUGH: [
    "{benchName} scored {benchPts} on your bench. {starterName} scored {starterPts} in your lineup. Swap them and you're through.",
    "You sat {benchName} ({benchPts}) for {starterName} ({starterPts}). That one call was the difference between moving on and this.",
    "The spot you needed was on your bench: {benchName}, {benchPts} points. You started {starterName} for {starterPts}.",
    "Start {benchName} over {starterName} and you go through. {benchPts} to {starterPts}. Sorry. You were going to find out.",
    "{benchName} put up {benchPts} from the folding chair. {starterName} gave you {starterPts}. Your season lived in that gap.",
    "One tap. {benchName} ({benchPts}) in, {starterName} ({starterPts}) out, and you're still playing.",
    "Your bench had the answer: {benchName}, {benchPts}. Your lineup had {starterName}, {starterPts}. That's the whole knockout.",
    "{benchName}'s {benchPts} would have sent you through. {starterName}'s {starterPts} sent you home.",
  ],
  COACH: [
    "{coach}'s team lost. If they win, you go through. Send him the bill.",
    "Your coach was {coach}. He lost. So did you, by less than a coach win is worth.",
    "A win from {coach} and you're still in this. He had one job.",
    "{coach} lost his game and took your season with him.",
  ],
  STEAL_SAT: [
    "You stole {got} from {from} and then left him on your bench. {gotPts} points, admired from a distance.",
    "{got}, stolen from {from}, never made your lineup. He scored {gotPts}. That's a museum piece, not a steal.",
    "You went to all the trouble of taking {got} off {from} and then sat him. {gotPts} points.",
    "{got} came over from {from}, took a seat, and scored {gotPts} for nobody.",
    "Stole {got}. Benched {got}. Scored {gotPts}, and none of them yours.",
    "You robbed {from} of {got} and used him as furniture. {gotPts} points on the bench.",
  ],
  SWAP_HIT: [
    "The thieves ran out of people to rob, so you and another team swapped. You got {got}, who scored {gotPts}. You gave up {droppedPts}. Accidental genius.",
    "Nobody left to steal, so it was a swap: {dropped} out, {got} in. {gotPts} to {droppedPts}. You'll take that every time.",
    "Your steal turned into a swap and the swap turned into {got} and {gotPts} points. Net +{net}.",
    "{got} arrived in a swap instead of a robbery and scored {gotPts} anyway. No crime, all profit.",
  ],
  SWAP_BUST: [
    "Every {pos} was spoken for, so your steal became a swap: {dropped} ({droppedPts}) for {got} ({gotPts}). Net {net}. You'd like to speak to a manager.",
    "You gave up {dropped} and got {got} in a swap. {droppedPts} for {gotPts}. That's a bad day at the flea market.",
    "No {pos} left to steal, so you swapped, and the swap cost you {net}. {got} scored {gotPts}, {dropped} had {droppedPts}.",
    "A swap: {got} for {dropped}. Net {net}. At least it was legal.",
  ],
  SWAP_MEH: [
    "Your steal became a swap, {dropped} for {got}, and the swap became nothing much. Net {net}.",
    "You and another team traded {pos}s because there was nobody left to rob. {gotPts} in, {droppedPts} out.",
    "{got} for {dropped} in a swap. {gotPts} for {droppedPts}. Two shrugs passing in the night.",
    "A swap instead of a steal: net {net}. Very civil. Very dull.",
  ],
  /* Added after a steal line when it was the second choice that happened. */
  SECOND: [
    "And he was your second choice.",
    "That was the backup plan, by the way.",
    "Not bad for plan B.",
    "Plan A never got off the bus.",
  ],
  ROBBED_SAT: [
    "{thief} stole {name} from you and then sat him. {pts} points, for nobody. Petty.",
    "{thief} took {name} off your roster just to put him on the bench. He scored {pts}. Rude and pointless.",
    "{name} got stolen by {thief}, who never played him. {pts} points went straight in the bin.",
    "{thief} robbed you of {name} and left him on the bench with {pts} points. Hostage situation.",
  ],
  /* Added after every robbery line: a steal here is a trade, so say what came back. */
  GOT_BACK: [
    "You got {back} in the trade: {backPts}.",
    "What came back was {back}, {backPts} points.",
    "In return: {back}, who scored {backPts}.",
    "{back} came the other way and scored {backPts}.",
    "Your consolation was {back} and {backPts} points.",
    "They left you {back}: {backPts} points.",
  ],
  FINAL_BLOCK_SAVED: [
    "{other} wanted {player}. Your block said no. He scored {pts}.",
    "{other} went for your {pos} and ran face first into your block. {player} stayed and scored {pts}.",
    "You guessed what {other} wanted and nailed the door shut. {player}: {pts} points.",
  ],
  FINAL_BLOCK_WASTED: [
    "You blocked {player}. {other} was looking at somebody else. He scored {pts}.",
    "Your block was on {player}. {other} never asked about him. {pts} points.",
    "You put a guard on {player} and {other} used a different door. {pts} points.",
  ],
};

/* -------------------------------------------------------- around the league -- */

export const JABS = {
  /* About the best score of the round. Never shown to the team that had it. */
  winner: [
    "{winner} had the best score of the round, {winnerScore}. Insufferable starts now.",
    "{winner} led everybody with {winnerScore}. Somebody steal their quarterback.",
    "{winner} went for {winnerScore}. That's the bar, and it's in the attic.",
    "Top score: {winner}, {winnerScore}. Please don't encourage them.",
    "{winner} put up {winnerScore} and will bring it up at dinner.",
    "Nobody touched {winner}'s {winnerScore}. Plenty of people touched rock bottom.",
    "{winner}: {winnerScore}. Check their pockets.",
    "{winner} scored {winnerScore} with a random roster, which is the most annoying way to do it.",
    "The round belonged to {winner} and their {winnerScore}. The chat will too.",
    "{winner} posted {winnerScore}. The rest of the league posted bail.",
    "Best of the bunch was {winner} with {winnerScore}. Rent a billboard, why don't you.",
    "{winner} at {winnerScore}. We checked the math, sadly.",
    "{winner} scored {winnerScore} and is typing something in the chat right now.",
    "High score: {winner}, {winnerScore}. Everybody boo politely.",
    "{winner} hung {winnerScore} on the round and didn't even say sorry.",
    "The bully of the round was {winner}, with {winnerScore}.",
    "{winnerScore} for {winner}. Block accordingly.",
    "{winner} got {winnerScore} out of a pile of strangers. Annoying.",
    "If you're looking for somebody to blame, {winner} scored {winnerScore}.",
    "{winner} leads the round in points ({winnerScore}) and in being unbearable.",
    "It was {winner}'s round: {winnerScore}. The rest of you were furniture.",
    "{winner} dropped {winnerScore} and moonwalked out.",
  ],
  /* About the teams sent home. {gone} is their names. */
  gone: [
    "Sent home: {gone}. Pour one out. A small one.",
    "The cut took {gone}. Their couches have been notified.",
    "Say goodbye to {gone}. Or don't. They can still read the chat.",
    "{gone} went home. The snacks were good while they lasted.",
    "Leaving us: {gone}. Please return your parking passes.",
    "Eliminated: {gone}. Wave.",
    "{gone} won't be needing a roster next round.",
    "The door hit {gone} on the way out.",
    "Farewell to {gone}. We hardly scouted ye.",
    "Gone: {gone}. Not forgotten, just not playing.",
    "Off the island: {gone}.",
    "The cut line ate {gone} for breakfast.",
    "Turn in your playbooks: {gone}.",
    "Now cheering from the stands: {gone}.",
    "{gone}: out. The rest of you: don't get comfortable.",
    "Lost at sea: {gone}. The ship sails on.",
  ],
  /* A round nobody left. */
  carry: [
    "{last} had the low score, {lastScore}, and lived. This time.",
    "{winner} leads with {winnerScore}. {last} is last with {lastScore}. Nobody's packing yet.",
    "{last} finished last with {lastScore} and got away with it. Luckiest team in the league.",
    "{winner} is out in front on {winnerScore}. Lots of football left to ruin that.",
    "No cut means {last} gets another shot after a {lastScore}. Make them regret it.",
    "{winner} scored {winnerScore} in the one round it couldn't knock anybody out.",
    "Everybody survived, even {last} and their {lastScore}. Especially them.",
    "{winner} has {winnerScore} and a target on their back.",
  ],
  final: [
    "Every other team in the league watched this one from the couch.",
    "The rest of the league finished third or worse. Remind them.",
    "The trophy is claimed. The chat is open. Behave.",
  ],
};

/* The weekly recap's own lines, as this game may use them. It has no weeks, standings,
 * Redraw or free agents; nobody loses their steal; a bench is 4 and not 6; its games are not all on Sunday; and a
 * robbed team gets a player back. A line that says otherwise is left out. */
const DOES_NOT_FIT =
  /\bweeks?\b|weekend|weekly|standings|overall|season|redraw|playoff|waiver|free agen|bracket|month|next year|\bagain\b|sunday|monday|tuesday|thursday|wednesday|\bsix\b|\bhalf\b|stat correction|nothing but memories|dress|inactive|didn't play|did not play|no-show|\babsent|locker room|on the injury list|empty-handed|left with nothing|zero for you|costs a scheme|finished higher|its own team/i;
export const fitsARound = (line) => !DOES_NOT_FIT.test(line);
