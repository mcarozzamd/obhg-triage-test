/* OB OnCall sites and provider rosters. EDIT THIS FILE to correct a name or add a site; no other file needs to change.
 *
 * To add a site, copy one block in OB_SITES and change it:
 *   id               short lowercase id, never changed once people use it (it names the stored data)
 *   name             what the Site picker shows
 *   legacy           true on the FIRST site only: it keeps the board and log data saved before sites existed
 *   importantNumbers grouped 1-tap phone directory for the site pack
 *   hospitalists     names as shown in the pick list (last name with Dr.)
 *   midwives         names as shown in the pick list (last name, CNM)
 *   privateClinics   clinics with their private physicians
 * Last names only; no patient data in this file.
 */
self.OB_SITES = [
  {
    id: 'christus-stmichael',
    name: 'CHRISTUS St. Michael (Texarkana)',
    legacy: true,
    defaultBoard: 'unit',
    importantNumbersNote: 'Tap Call for direct 10-digit dialing. All 903-614-xxxx lines dial as 724-xxxx from in-house hospital phones.',
    importantNumbers: [
      {
        group: 'L&D / OB Unit',
        items: [
          { label: 'L&D Charge Nurse', phone: '903-748-2675', tel: '+19037482675' },
          { label: 'L&D Reception Desk', phone: '903-614-2606', tel: '+19036142606', ext: '724-2606' },
          { label: 'L&D Main Desk (Line 1)', phone: '903-614-2607', tel: '+19036142607', ext: '724-2607' },
          { label: 'L&D Main Desk (Line 2)', phone: '903-614-2608', tel: '+19036142608', ext: '724-2608' },
          { label: 'L&D Main Desk (Line 3)', phone: '903-614-2609', tel: '+19036142609', ext: '724-2609' },
          { label: 'L&D Main Desk (Line 4)', phone: '903-614-2615', tel: '+19036142615', ext: '724-2615' },
          { label: 'L&D Back Desk', phone: '903-614-6241', tel: '+19036146241', ext: '724-6241' },
          { label: 'Mother/Baby Charge', phone: '903-824-1969', tel: '+19038241969' }
        ]
      },
      {
        group: 'Neonatal & Pediatrics',
        items: [
          { label: 'NICU Charge Phone', phone: '903-748-0257', tel: '+19037480257' },
          { label: 'NICU Unit', phone: '903-614-2688', tel: '+19036142688', ext: '724-2688' },
          { label: 'Pediatrics', phone: '903-614-2635', tel: '+19036142635', ext: '724-2635' }
        ]
      },
      {
        group: 'Anesthesia & Critical Support',
        items: [
          { label: 'Anesthesia 24-Hr On-Call', phone: '903-556-8043', tel: '+19035568043' },
          { label: 'Anesthesia Lounge', phone: '903-614-2977', tel: '+19036142977', ext: '724-2977' },
          { label: 'Rapid Response', phone: '903-614-7120', tel: '+19036147120', ext: '724-7120' },
          { label: 'Blood Bank', phone: '903-614-2845', tel: '+19036142845', ext: '724-2845' },
          { label: 'Pharmacy', phone: '903-614-2922', tel: '+19036142922', ext: '724-2922' },
          { label: 'Transfer Center', phone: '903-614-8726', tel: '+19036148726', ext: '724-8726' }
        ]
      },
      {
        group: 'ICUs',
        items: [
          { label: 'MICU', phone: '903-614-2891', tel: '+19036142891', ext: '724-2891' },
          { label: 'SICU', phone: '903-614-2904', tel: '+19036142904', ext: '724-2904' },
          { label: 'CVICU', phone: '903-614-2514', tel: '+19036142514', ext: '724-2514' }
        ]
      }
    ],
    hospitalists: [
      'Dr. Bingham', 'Dr. Bolinjkar', 'Dr. Carozza', 'Dr. Castellanos', 'Dr. Cunningham', 'Dr. English',
      'Dr. Foster-Rettig', 'Dr. Gillean', 'Dr. Godley', 'Dr. Kelley', 'Dr. Ledley', 'Dr. Leonard', 'Dr. Mason',
      'Dr. McCain', 'Dr. Ofori', 'Dr. Olsen', 'Dr. Pagette', 'Dr. Sehgal', 'Dr. Shuman'
    ],
    midwives: [
      'Calaway, CNM', 'Kenny, CNM', 'Lopez, CNM', 'Nieves, CNM', 'Reynolds, CNM', 'Seifer, CNM', 'Sharrock, CNM', 'Waters, CNM', 'Wyatt, CNM'
    ],
    privateClinics: [
      { clinic: 'Genesis', physicians: ['Dr. Scales'] },
      { clinic: "Women's Health Care", physicians: ['Dr. Jayaprabhu'] },
      { clinic: 'CHRISTUS', physicians: ['Dr. Shuman', 'Dr. Leonard'] },
      { clinic: 'Collom & Carney', physicians: ['Dr. Greathouse'] },
      { clinic: 'Thomas Wilson, MD', physicians: ['Dr. Wilson'] }
    ]
  }
];
