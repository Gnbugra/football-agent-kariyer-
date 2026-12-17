import 'dart:math' as math;

/// The reconstructed web scoring model, expressed in Dart.
///
/// The constants in this model originated in the web implementation. They
/// have not been independently recovered from the original Android binary.
abstract final class MatchRules {
  static double chance(num seed) {
    final value = math.sin(seed * 19.367 + 0.317) * 43758.5453;
    return value - value.floor();
  }

  static int goalsFromShots(num seed, num power, num shotSpacing) {
    var goals = 0;
    for (var shot = 0; shot < 8; shot++) {
      if (chance(seed + shot * shotSpacing) < power) goals++;
    }
    return goals;
  }

  static int leagueGoals(
    num seed,
    num strength,
    num opponentStrength,
    int attack,
    int opponentDefense,
    bool home,
  ) {
    final advantage = (strength - opponentStrength) / 170;
    final baseline = home ? 0.19 : 0.15;
    final power = (baseline + advantage + (attack - opponentDefense) * 0.023)
        .clamp(0.035, 0.52);
    return goalsFromShots(home ? seed : seed + 83.3, power, 11.39);
  }

  static int tournamentGoals(
    num seed,
    num strength,
    num opponentStrength,
    bool home,
  ) {
    final delta = ((strength - opponentStrength) / 230).clamp(-0.15, 0.15);
    return goalsFromShots(home ? seed : seed + 83.3, 0.19 + delta, 6.43);
  }

  static int projectedLeagueGoals(
    int home,
    int away,
    num homeReputation,
    num awayReputation,
    int year,
    int week,
    bool forHome,
  ) {
    final seed = forHome ? home + away * 3 : away + home * 7;
    final value =
        math.sin(seed * 19.367 + year * 0.17 + week * 31.7) * 43758.5453;
    final random = value - value.floor();
    final advantage = (homeReputation - awayReputation).clamp(-3, 3);
    final range = forHome ? 3.8 + advantage * 0.7 : 3.2 - advantage * 0.6;
    return (random * math.max(1, range)).floor();
  }
}
