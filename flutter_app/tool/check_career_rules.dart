import 'dart:io';

// The check also runs without Flutter package resolution.
// ignore: avoid_relative_lib_imports
import '../lib/game/career_rules.dart';
// ignore: avoid_relative_lib_imports
import '../lib/game/match_rules.dart';

void expect(Object? result, Object? expected, String description) {
  if (result != expected) {
    throw StateError('$description: expected $expected, got $result');
  }
}

void main() {
  expect(CareerRules.canTalk(60), false, 'Conversation rejects 60');
  expect(CareerRules.canTalk(61), true, 'Conversation accepts 61');
  expect(CareerRules.canDiscussTransfer(100), false, 'Transfer rejects 100');
  expect(CareerRules.canDiscussTransfer(101), true, 'Transfer accepts 101');
  expect(
    CareerRules.signingThreshold(20, false, false),
    71,
    'Young free agent',
  );
  expect(
    CareerRules.signingThreshold(21, false, false),
    75,
    'Adult free agent',
  );
  expect(CareerRules.signingThreshold(20, true, false), 90, 'One commitment');
  expect(CareerRules.signingThreshold(20, false, true), 90, 'Other agency');
  expect(CareerRules.signingThreshold(20, true, true), 100, 'Two commitments');
  expect(CareerRules.canChangeNationality(19), true, 'Nationality at 19');
  expect(CareerRules.canChangeNationality(20), false, 'Nationality at 20');
  expect(CareerRules.isChairman(5099), false, 'Less than 51 percent');
  expect(CareerRules.isChairman(5100), true, 'Exactly 51 percent');
  expect(
    CareerRules.minimumSharesAfterSale(6200),
    5100,
    'Chairman sales floor',
  );
  expect(
    CareerRules.minimumSharesAfterSale(4900),
    0,
    'Other shareholder sales floor',
  );
  expect(CareerRules.canBuyShares(1, false), false, 'Trading starts week 2');
  expect(CareerRules.canBuyShares(2, false), true, 'Trading first week');
  expect(CareerRules.canBuyShares(19, false), true, 'Trading last week');
  expect(CareerRules.canBuyShares(20, false), false, 'Trading closed week 20');
  expect(
    CareerRules.canBuyShares(10, true),
    false,
    'Blocked in transfer window',
  );
  expect(CareerRules.sharePurchasePrice(10000, 1000), 10300, 'Share tax');
  expect(CareerRules.sharePurchasePrice(10000, 500), 5150, 'Partial share tax');
  expect(CareerRules.donationFrom(15700), 471, 'Donation');
  expect(CareerRules.clubValuation(3000, 1000, 500, 300), 4200, 'Valuation');
  expect(CareerRules.canRecommend(1), false, 'Insufficient relationship');
  expect(CareerRules.canRecommend(2), true, 'Sufficient relationship');
  expect(CareerRules.hasSquadSpace(35, 35, false, 0, 0), false, 'Full squad');
  expect(
    CareerRules.hasSquadSpace(34, 35, true, 10, 10),
    false,
    'Full foreign quota',
  );
  expect(
    CareerRules.hasSquadSpace(34, 35, false, 10, 10),
    true,
    'Domestic player',
  );
  expect(
    CareerRules.hasSquadSpace(34, 35, true, 10, 0),
    true,
    'No foreign quota',
  );
  expect(MatchRules.goalsFromShots(10, 0, 11.39), 0, 'No chances converted');
  expect(MatchRules.goalsFromShots(10, 1, 11.39), 8, 'All chances converted');
  expect(
    MatchRules.leagueGoals(1234, 76, 62, 1, 0, true),
    2,
    'Web league model',
  );
  expect(
    MatchRules.leagueGoals(1234, 62, 76, 0, 1, false),
    0,
    'Web away model',
  );
  stdout.writeln('33 Dart rule checks passed.');
}
