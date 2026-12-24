/* One real hand of Beat the Champ, for the homepage's picture of the game.
 *
 * The games themselves (games.js) are only fetched when PLAY is pressed, so these sixteen
 * are copied out of it: place in the list, name, position, season, week, team, opponent,
 * home, team score, opponent score. tests/beatChamp.test.js checks each against the
 * original. No points, as on the real screen.
 */

const card = ([id, name, pos, season, week, team, opp, home, us, them]) =>
  ({ id, name, pos, season, week, team, opp, home: !!home, us, them });

const MINE = [
  [3716,"Russell Wilson","QB",2012,3,"SEA","GB",1,14,12],
  [700,"Tiki Barber","RB",2006,5,"NYG","WAS",1,19,3],
  [1041,"Rod Smith","WR",2001,3,"DEN","BAL",1,13,20],
  [574,"Tony Gonzalez","TE",2000,13,"KC","LAC",0,16,17],
  [4494,"Travis Kelce","TE",2018,2,"KC","PIT",0,42,37],
  [1452,"Tom Brady","QB",2011,4,"NE","LV",0,31,19],
  [2842,"DeAngelo Williams","RB",2015,10,"PIT","CLE",1,30,9],
  [3066,"DeSean Jackson","WR",2009,6,"PHI","LV",0,9,13],
];

const CHAMP = [
  [2430,"Ben Roethlisberger","QB",2018,3,"PIT","TB",0,30,27],
  [3135,"Jamaal Charles","RB",2009,15,"KC","CLE",1,34,41],
  [4100,"Mike Evans","WR",2022,1,"TB","DAL",0,19,3],
  [4477,"Zach Ertz","TE",2016,8,"PHI","DAL",0,23,29],
  [5477,"Lamar Jackson","QB",2019,7,"BAL","SEA",0,30,16],
  [5151,"Nick Chubb","RB",2020,14,"CLE","BAL",1,42,47],
  [2622,"Brandon Marshall","WR",2015,10,"NYJ","BUF",1,17,22],
  [1564,"Todd Heap","TE",2005,15,"BAL","GB",1,48,3],
];

/* step 0 is the Steal, the first screen of a hand. */
export const SAMPLE_HAND = { step: 0, mine: MINE.map(card), champ: CHAMP.map(card), log: {} };
