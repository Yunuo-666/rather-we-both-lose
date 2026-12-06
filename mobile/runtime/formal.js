// Values in a formal round follow the existing illustration from left to right.
const formalNames = [msg('yellow'), msg('green'), msg('red'), msg('you')];
const playerIndex = 3;
// The four numerical slots are the three original strategy IDs and the player.
// A roster maps each stable slot to one color; legacy records have no roster.
const colors = ['yellow', 'green', 'red', 'blue'];
const legacyRoster = [0, 1, 2, 3];
let roster = legacyRoster;
// Keep numerical slots unchanged. Only views consume this permutation.
function displayOrder(mapping = roster) {
  return [playerIndex, ...colors.map((_, color) => mapping.indexOf(color)).filter(slot => slot !== playerIndex)];
}
function validRoster(value) {
  return value === undefined || Array.isArray(value) && value.length === 4 &&
    new Set(value).size === 4 && value.every(i => Number.isInteger(i) && i >= 0 && i < 4);
}
function useRoster(value = legacyRoster) {
  roster = value;
  formalNames.splice(0, 4, ...value.map((color, slot) => slot === playerIndex
    ? msg('you') : msg(colors[color])));
}
function newRoster(player, randomize = true) {
  const others = legacyRoster.filter(color => color !== player);
  if (randomize) for (let i = others.length - 1; i > 0; i--) {
    const j = randomInteger(0, i);
    [others[i], others[j]] = [others[j], others[i]];
  }
  return [...others, player];
}
const roundLimit = 6;

function randomInteger(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function lockNpcChoices(previous, baselineLast) {
  let yellow = randomInteger(0, 5);
  const green = randomInteger(15, 20);
  const remembered = previous ?? baselineLast;
  let red = 10;
  if (remembered) {
    const [previousYellow, previousGreen, previousRed, previousPlayer] = remembered.contributions;
    red = Math.round((previousYellow + previousGreen + previousPlayer) / 3);
    if (baselineLast && previous?.received?.[0] >= 1 &&
        (previousGreen + previousRed + previousPlayer) / 3 - previousYellow >= 4 &&
        Math.random() < 0.5) {
      yellow = Math.min(5, yellow + 2);
    }
  }
  return Object.freeze([yellow, green, Math.max(0, Math.min(20, red))]);
}

function summarizeRounds(rounds) {
  const total = values => values.reduce((a, b) => a + b, 0);
  const playerInputs = rounds.map(round => round.contributions[playerIndex]);
  const groupInputs = rounds.map(round => round.total / formalNames.length);
  const averageInputs = formalNames.map((_, i) =>
    total(rounds.map(round => round.contributions[i])) / rounds.length);
  return {
    playerInputs, groupInputs, averageInputs,
    overallAverage: total(rounds.map(round => round.total)) / (rounds.length * formalNames.length),
    playerEarnings: total(rounds.map(round => round.balances[playerIndex])),
    groupEarnings: total(rounds.map(round => total(round.balances)))
  };
}
