/// Football Agent career rules reconstructed from the bundled Turkish guide.
///
/// Share amounts use basis points: 100 points equal 1% of the club.
abstract final class CareerRules {
  static const talkThreshold = 60;
  static const transferThreshold = 100;
  static const chairmanThreshold = 5100;
  static const nationalityAgeLimit = 20;
  static const recommendationRelationship = 2;

  // References: page1, page3 and page3b in i18n_tr.json.
  static bool canTalk(int affinity) => affinity > talkThreshold;

  static bool canDiscussTransfer(int affinity) => affinity > transferThreshold;

  static int signingThreshold(int age, bool hasClub, bool hasOtherAgency) {
    if (hasClub && hasOtherAgency) return 100;
    if (hasClub || hasOtherAgency) return 90;
    return age < 21 ? 71 : 75;
  }

  // Reference: Change_Nation.
  static bool canChangeNationality(int age) => age < nationalityAgeLimit;

  // References: pa_finans and tut4.
  static bool isChairman(int shares) => shares >= chairmanThreshold;

  static int minimumSharesAfterSale(int shares) =>
      isChairman(shares) ? chairmanThreshold : 0;

  static bool canBuyShares(int week, bool transferWindowOpen) =>
      week >= 2 && week <= 19 && !transferWindowOpen;

  static int sharePurchasePrice(num tenPercentQuote, int basisPoints) =>
      (tenPercentQuote * basisPoints / 1000 * 1.03).round();

  static int donationFrom(num currentBalance) =>
      (currentBalance * 0.03).floor();

  static num clubValuation(
    num squadValue,
    num balance,
    num investments,
    num maintenanceDebt,
  ) => squadValue + balance + investments - maintenanceDebt;

  // Reference: pa_kulup. The caller supplies the league's foreign player quota.
  static bool canRecommend(int relationship) =>
      relationship >= recommendationRelationship;

  static bool hasSquadSpace(
    int squadSize,
    int squadLimit,
    bool signsForeignPlayer,
    int foreignCount,
    int foreignLimit,
  ) {
    if (squadSize >= squadLimit) return false;
    return !signsForeignPlayer ||
        foreignLimit <= 0 ||
        foreignCount < foreignLimit;
  }
}
