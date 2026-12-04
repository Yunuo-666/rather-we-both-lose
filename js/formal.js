// Values in a formal round follow the existing illustration from left to right.
const formalNames = [msg('yellow'), msg('green'), msg('red'), msg('you')];
const playerIndex = 3;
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
