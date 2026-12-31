// Starting points. Every person, place, quote and number here is invented.

export const templates = [
  {
    id: 'experiment',
    use: 'Pick one low-risk thing to try',
    team: {
      name: 'Experiment picker', mode: 'swarm', form: 'answer',
      roles: [
        { name: 'Listener', task: 'Find real evidence of demand in the notes. Separate people who asked from people who paid.' },
        { name: 'Producer', task: 'Design the smallest test that fits the time, space and money available.' },
        { name: 'Skeptic', task: 'Find the most likely way this fails. Suggest the point at which to stop.' }
      ],
      finish: 'Recommend one experiment, with a way to tell if it worked and a reason to stop.',
      criteria: ['Recommends one experiment, not several', 'Fits every limit in the notes', 'Says what result would count as success', 'Says when to stop']
    },
    brief: {
      goal: 'Choose one low-risk way to fill the empty evening seats at our print studio.',
      notes: 'Thursday evenings have eight open seats and two instructors.\nFour visitors asked for a shorter introductory class after work.\n' +
        'A new ink order would go over the budget for this test.\nOnly the front room is free, for up to 45 minutes.\n' +
        'The last discount filled two seats, and one of those people came back.'
    }
  },
  {
    id: 'feedback',
    use: 'Turn raw comments into priorities',
    team: {
      name: 'Feedback readers', mode: 'relay', form: 'answer',
      roles: [
        { name: 'Sorter', task: 'Group the comments by the problem behind them, not by the feature people ask for.' },
        { name: 'Quote checker', task: 'Check that each group is backed by real comments. Remove or merge weak groups.' },
        { name: 'Prioritizer', task: 'Rank the groups by how many people are affected and how badly.' }
      ],
      finish: 'List the top three problems in order, with the evidence for each and what you would fix first.',
      criteria: ['Ranks no more than three problems', 'Backs each problem with a comment', 'Separates the problem from the requested feature', 'Says what to fix first and why']
    },
    brief: {
      goal: 'Decide what to fix first in our bike repair booking app.',
      notes: 'I booked for Tuesday but the shop had me down for Wednesday.\nCan you add dark mode?\nHad to call because I couldn’t tell if my bike was ready.\n' +
        'The reminder came after my slot had passed.\nPlease text me when the repair is done.\nLove the staff, hate the calendar. It showed the wrong day.\n' +
        'I turned up and nobody knew I was coming.'
    }
  },
  {
    id: 'launch',
    use: 'Plan something small and real',
    team: {
      name: 'Launch crew', mode: 'parallel', form: 'answer',
      roles: [
        { name: 'Audience scout', task: 'Say who this is for, why they would care and where they already spend time.' },
        { name: 'Scheduler', task: 'Turn the date and the people available into a short, realistic plan.' },
        { name: 'Risk spotter', task: 'Name the three most likely problems and a cheap way to prevent each.' }
      ],
      finish: 'Write a one-page launch plan with dates, owners and the first three actions.',
      criteria: ['Names who it is for', 'Gives every action an owner and a date', 'Fits the people and budget in the notes', 'Includes a plan for the biggest risk']
    },
    brief: {
      goal: 'Plan the first repair café evening at our town library.',
      notes: 'The evening is Friday 12 March, 6 to 8 pm.\nThree volunteers can fix lamps and toasters. Nobody can fix phones.\nThe budget is 60 for tea and posters.\n' +
        'Priya opens the building. Tom runs the library newsletter, which goes out on the first of each month.\nLast year’s book swap drew about 25 people.'
    }
  },
  {
    id: 'proposal',
    use: 'Test an idea before you commit',
    team: {
      name: 'Proposal testers', mode: 'parallel', form: 'answer',
      roles: [
        { name: 'Supporter', task: 'Make the strongest honest case for the proposal, using only the notes.' },
        { name: 'Opponent', task: 'Make the strongest honest case against it. Attack the assumptions, not the people.' },
        { name: 'Cost checker', task: 'List every cost and commitment, including the ones the proposal leaves out.' }
      ],
      finish: 'Say go, wait or no, with the two strongest reasons and what would change your mind.',
      criteria: ['Gives a clear go, wait or no', 'Includes the strongest point against its own answer', 'Counts the costs in the notes', 'Says what evidence would change the answer']
    },
    brief: {
      goal: 'Should our bakery start a weekly bread subscription?',
      notes: 'Forty regulars buy a loaf at least once a week.\nEleven said they would subscribe. Nobody has been asked to pay in advance.\nThe oven is full on Saturdays and half empty on Tuesdays.\n' +
        'Delivery would need a second driver at 90 a week.\nA nearby bakery stopped its subscription after five months.'
    }
  },
  {
    id: 'message',
    use: 'Write something people will act on',
    team: {
      name: 'Message writers', mode: 'parallel', form: 'message',
      roles: [
        { name: 'First reader', task: 'Say what the people getting this need to know first, and what they will ask next.' },
        { name: 'Fact keeper', task: 'List the exact dates, places, names and amounts to use. Name anything the reader needs that the notes leave out.' },
        { name: 'Plain speaker', task: 'Write the hardest or most important part in two or three plain sentences, as if you were saying it to them in person. If something went wrong, say so and apologize.' }
      ],
      finish: 'Write the message itself, ready to send.',
      criteria: ['Reads like a message, ready to send', 'Opens with what matters most to the reader', 'Makes clear what the reader should do next', 'Under 150 words']
    },
    brief: {
      goal: 'Write to the parents of our swimming club. The pool is closing for repairs.',
      notes: 'The pool is closed from Monday 1 March to Friday 19 March while the filters are replaced.\nLessons move to the pool at Hartwell School, ten minutes away by car. Days and times stay the same.\n' +
        'Hartwell has no café, and only 12 parking spaces.\nAnyone who can’t make it gets a credit if they email Dana by 20 February.\n' +
        'Last year we announced a closure two days before, and 14 parents complained.\nWe don’t know yet if the changing rooms will be open for brothers and sisters.'
    }
  }
];

const first = templates[0];

// Written by hand to show how a comparison works. No AI produced any of it, and the usage figures are made up.
export const sample = {
  id: 'sample', compare: true, status: 'done', label: 'Written by hand', order: ['solo', 'team'],
  team: { ...first.team, version: 1, retry: true, refine: true, required: '', lessons: [] },
  brief: first.brief,
  entries: {
    team: {
      text: 'Run one 45-minute taster class in the front room next Thursday, using the ink you already have [3, 4].\n\n' +
        'Four visitors asked for a shorter class after work [2], and Thursday has eight open seats and two instructors [1]. Asking is not booking, so the point is to see whether they pay.\n\n' +
        '- Success: at least five of the eight seats are booked by Wednesday evening.\n' +
        '- Stop: if fewer than three people book, cancel it and ask those four visitors what got in the way.\n' +
        '- Don’t discount it. Last time that filled two seats, and one of those people came back [5].\n' +
        '- Send one reminder on Wednesday. Reminders usually fill about 20% of empty places.\n' +
        '- Still uncertain: nothing in the notes says what people would pay. Settle on one price before you announce it.',
      checks: [
        { met: true, why: 'One taster class.' }, { met: true, why: 'Uses the front room, 45 minutes and current ink.' },
        { met: true, why: 'Five of eight seats booked.' }, { met: true, why: 'Fewer than three bookings.' }
      ],
      before: {
        text: 'Run one 45-minute taster class in the front room next Thursday, using the ink you already have [3, 4].\n\nFour visitors asked for a shorter class after work [2], and there are eight open seats [1].\n\n- Success: at least five of the eight seats are booked.',
        checks: [{ met: true, why: 'One taster class.' }, { met: true, why: 'Fits the room and the ink.' }, { met: true, why: 'Five of eight seats.' }, { met: false, why: 'No point at which to stop.' }],
        unbacked: null
      },
      unbacked: [{ sentence: 'Reminders usually fill about 20% of empty places.', part: 'Reminders usually fill about 20% of empty places.' }],
      warnings: [], flags: [{ sentence: 'Reminders usually fill about 20% of empty places.', why: '“20%” isn’t in your notes.' }],
      reveals: null, usage: { calls: 9, ms: 67000, sent: 16700, received: 4900, tokens: null }
    },
    solo: {
      text: 'Invite the four visitors who asked to a short class this Thursday, and let each of them bring a friend [1, 2].\n\n' +
        'It’s the smallest test you can run. You already know who to ask, and the front room is free for 45 minutes [4].\n\n' +
        '- Success: three of the four come, and at least one asks about the next class.\n' +
        '- Stop: if fewer than two come, drop the idea of a short class.\n' +
        '- Keep to the ink you have, because a new order would go over budget [3].\n' +
        '- Look again after 14 days to see whether any of them has booked.',
      checks: [
        { met: true, why: 'One invitation-only class.' }, { met: true, why: 'Uses the front room, 45 minutes and current ink.' },
        { met: true, why: 'Three of four come.' }, { met: true, why: 'Fewer than two come.' }
      ],
      unbacked: [], warnings: [],
      flags: [{ sentence: 'Look again after 14 days to see whether any of them has booked.', why: '“14” isn’t in your notes.' }],
      reveals: null, usage: { calls: 3, ms: 23000, sent: 6500, received: 1600, tokens: null }
    }
  },
  trace: [
    { side: 'team', name: 'Coordinator', kind: 'plan', state: 'done', calls: 1, warnings: [], output: 'Listener: Who asked, and has anyone paid?\nProducer: Fit a class into 45 minutes and one room.\nSkeptic: Set a stopping point before money is spent.' },
    { side: 'team', name: 'Listener', kind: 'work', state: 'done', calls: 1, warnings: [], output: 'Four visitors asked for a shorter class after work [2]. None of them has booked or paid. The last discount brought in two people, and one came back [5]. Treat the interest as real but unproven.' },
    { side: 'team', name: 'Producer', kind: 'work', state: 'done', calls: 1, warnings: [], output: 'One 45-minute taster class in the front room [4] on a Thursday, when eight seats and two instructors are free [1]. Use existing ink, because a new order breaks the budget [3].' },
    { side: 'team', name: 'Skeptic', kind: 'work', state: 'done', calls: 1, warnings: [], output: 'The likely failure is that people who asked don’t book. Decide the lowest number of bookings now, and don’t rescue it with a discount. That didn’t build repeat visits last time [5].' },
    { side: 'team', name: 'Editor', kind: 'write', state: 'done', calls: 1, warnings: [], output: 'First version of the taster class plan, without a stopping point.' },
    { side: 'team', name: 'Checker', kind: 'check', state: 'done', calls: 1, warnings: [], output: 'Missed: Says when to stop (No point at which to stop.)' },
    { side: 'team', name: 'Editor', kind: 'revise', state: 'done', calls: 1, warnings: [], output: 'Added a stopping point and the open question about price.' },
    { side: 'team', name: 'Checker', kind: 'check', state: 'done', calls: 1, warnings: [], output: 'All four checks met.' },
    { side: 'team', name: 'Checker', kind: 'facts', state: 'done', calls: 1, warnings: [], output: 'Not found: Reminders usually fill about 20% of empty places.' },
    { side: 'solo', name: 'One agent', kind: 'write', state: 'done', calls: 1, warnings: [], output: 'The invitation-only class plan.' },
    { side: 'solo', name: 'Checker', kind: 'check', state: 'done', calls: 1, warnings: [], output: 'All four checks met.' },
    { side: 'solo', name: 'Checker', kind: 'facts', state: 'done', calls: 1, warnings: [], output: 'Everything it states is in the goal or the notes. The 14 days are advice.' }
  ],
  problems: {}, revisions: [], judged: null
};
