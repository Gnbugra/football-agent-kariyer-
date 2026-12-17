import 'dart:js_interop';

// The compiler entry point also runs without Flutter package resolution.
// ignore: avoid_relative_lib_imports
import '../lib/game/career_rules.dart';
// ignore: avoid_relative_lib_imports
import '../lib/game/match_rules.dart';

@JS('footballAgentCareerRules')
external set _rules(_CareerRulesExports value);

@JS('footballAgentMatchRules')
external set _matches(_MatchRulesExports value);

extension type _CareerRulesExports._(JSObject _) implements JSObject {
  external _CareerRulesExports({
    required int talkThreshold,
    required int transferThreshold,
    required int chairmanThreshold,
    required JSFunction canTalk,
    required JSFunction canDiscussTransfer,
    required JSFunction signingThreshold,
    required JSFunction canChangeNationality,
    required JSFunction isChairman,
    required JSFunction minimumSharesAfterSale,
    required JSFunction canBuyShares,
    required JSFunction sharePurchasePrice,
    required JSFunction donationFrom,
    required JSFunction clubValuation,
    required JSFunction canRecommend,
    required JSFunction hasSquadSpace,
  });
}

extension type _MatchRulesExports._(JSObject _) implements JSObject {
  external _MatchRulesExports({
    required JSFunction chance,
    required JSFunction goalsFromShots,
    required JSFunction leagueGoals,
    required JSFunction tournamentGoals,
    required JSFunction projectedLeagueGoals,
  });
}

void main() {
  _rules = _CareerRulesExports(
    talkThreshold: CareerRules.talkThreshold,
    transferThreshold: CareerRules.transferThreshold,
    chairmanThreshold: CareerRules.chairmanThreshold,
    canTalk: CareerRules.canTalk.toJS,
    canDiscussTransfer: CareerRules.canDiscussTransfer.toJS,
    signingThreshold: CareerRules.signingThreshold.toJS,
    canChangeNationality: CareerRules.canChangeNationality.toJS,
    isChairman: CareerRules.isChairman.toJS,
    minimumSharesAfterSale: CareerRules.minimumSharesAfterSale.toJS,
    canBuyShares: CareerRules.canBuyShares.toJS,
    sharePurchasePrice: CareerRules.sharePurchasePrice.toJS,
    donationFrom: CareerRules.donationFrom.toJS,
    clubValuation: CareerRules.clubValuation.toJS,
    canRecommend: CareerRules.canRecommend.toJS,
    hasSquadSpace: CareerRules.hasSquadSpace.toJS,
  );
  _matches = _MatchRulesExports(
    chance: MatchRules.chance.toJS,
    goalsFromShots: MatchRules.goalsFromShots.toJS,
    leagueGoals: MatchRules.leagueGoals.toJS,
    tournamentGoals: MatchRules.tournamentGoals.toJS,
    projectedLeagueGoals: MatchRules.projectedLeagueGoals.toJS,
  );
}
