// Singapore public holidays as announced by the Ministry of Manpower.
// When one falls on a Sunday, the Monday after is a public holiday too.
// Add each new year here once MOM announces it (usually around June the year before).
(function (root) {
  'use strict';
  const HOLIDAYS = {
    '2026-01-01': 'New Year’s Day',
    '2026-02-17': 'Chinese New Year',
    '2026-02-18': 'Chinese New Year',
    '2026-03-21': 'Hari Raya Puasa',
    '2026-04-03': 'Good Friday',
    '2026-05-01': 'Labour Day',
    '2026-05-27': 'Hari Raya Haji',
    '2026-05-31': 'Vesak Day',
    '2026-06-01': 'Vesak Day (Monday off)',
    '2026-08-09': 'National Day',
    '2026-08-10': 'National Day (Monday off)',
    '2026-11-08': 'Deepavali',
    '2026-11-09': 'Deepavali (Monday off)',
    '2026-12-25': 'Christmas Day',
    '2027-01-01': 'New Year’s Day',
    '2027-02-06': 'Chinese New Year',
    '2027-02-07': 'Chinese New Year',
    '2027-02-08': 'Chinese New Year (Monday off)',
    '2027-03-10': 'Hari Raya Puasa',
    '2027-03-26': 'Good Friday',
    '2027-05-01': 'Labour Day',
    '2027-05-17': 'Hari Raya Haji',
    '2027-05-20': 'Vesak Day',
    '2027-08-09': 'National Day',
    '2027-10-28': 'Deepavali',
    '2027-12-25': 'Christmas Day',
  };
  if (typeof module === 'object' && module.exports) module.exports = HOLIDAYS;
  else root.HOLIDAYS = HOLIDAYS;
})(globalThis);
