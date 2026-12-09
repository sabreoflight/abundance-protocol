// The checked quotes page at /library/wallace-wattles-quotes (rendered by lib/library.js).
// Every quote is checked word for word against its Gutenberg text, AND checked to sit in the chapter given
// (tools/check_library_quotes.js; also in the smoke test). `shared` verdicts are checked too: a "not found" line
// must really be absent from all three books. Generated 2026-12-09 from the located list; edit by hand from here.
// Being Well's diet advice (skip breakfast, don't eat without hunger) is unsafe by today's standards: never quote it.
module.exports = {
  slug: 'wallace-wattles-quotes',
  title: 'Wallace D. Wattles Quotes, Checked Against the Original Books',
  desc: '48 Wallace D. Wattles quotes on gratitude, vision, action and creating, each checked word for word against the original books, with book and chapter. Plus the ones he never wrote.',
  published: '2026-12-09',
  books: {
    sogr: { title: 'The Science of Getting Rich', year: '1910', url: 'https://www.gutenberg.org/ebooks/59844', source: 'the-science-of-getting-rich.gutenberg-59844.txt', guide: '/library/the-science-of-getting-rich' },
    sobw: { title: 'The Science of Being Well', year: '1910', url: 'https://www.gutenberg.org/ebooks/33917', source: 'the-science-of-being-well.gutenberg-33917.txt' },
    wit: { title: 'What is Truth?', year: '1909', url: 'https://www.gutenberg.org/ebooks/76483', source: 'what-is-truth.gutenberg-76483.txt' },
  },
  // Chapter titles, for the citations.
  chapterTitles: {
    sogr: { I: 'The Right to Be Rich', II: 'There Is a Science of Getting Rich', III: 'Is Opportunity Monopolized?', IV: 'The First Principle', V: 'Increasing Life', VI: 'How Riches Come to You', VII: 'Gratitude', VIII: 'Thinking in the Certain Way', IX: 'How to Use the Will', X: 'Further Use of the Will', XI: 'Acting in the Certain Way', XII: 'Efficient Action', XIII: 'Getting into the Right Business', XIV: 'The Impression of Increase', XV: 'The Advancing Man', XVI: 'Some Cautions', XVII: 'Summary' },
    sobw: { V: 'Faith', VI: 'Use of the Will' },
    wit: { I: 'Time', VI: 'The Beginning of Motion', VII: 'Man and His Powers' },
  },
  intro: [
    'Most quote sites copy each other, and Wattles’ words drift a little with every copy. Some lines that carry his name aren’t in his books at all.',
    'Every quote on this page was checked word for word against the original texts, and each one shows the book and chapter it comes from, so you can quote him with confidence. The capitals are his.',
  ],
  themes: [
  {
    "id": "gratitude",
    "name": "On gratitude",
    "intro": "Wattles called gratitude the whole of the inner work: the habit that keeps the mind on the best and turns expectation into faith.",
    "quotes": [
      {
        "text": "The whole process of mental adjustment and atonement can be summed up in one word, gratitude.",
        "book": "sogr",
        "ch": "VII"
      },
      {
        "text": "The grateful mind is constantly fixed upon the best; therefore it tends to become the best; it takes the form or character of the best, and will receive the best.",
        "book": "sogr",
        "ch": "VII"
      },
      {
        "text": "Faith is born of gratitude.",
        "book": "sogr",
        "ch": "VII"
      },
      {
        "text": "The grateful mind continually expects good things, and expectation becomes faith.",
        "book": "sogr",
        "ch": "VII"
      },
      {
        "text": "It is necessary, then, to cultivate the habit of being grateful for every good thing that comes to you; and to give thanks continuously.",
        "book": "sogr",
        "ch": "VII"
      },
      {
        "text": "The exercise of GRATITUDE will never fail to strengthen your faith and renew your purpose.",
        "book": "sogr",
        "ch": "XIII"
      },
      {
        "text": "Be, all the time, in a grateful frame of mind, and let gratitude be evident in your speech.",
        "book": "sobw",
        "ch": "V"
      },
      {
        "text": "In times of doubt, trial, and temptation, the exercise of gratitude is always a sheet anchor which will prevent you from being swept away.",
        "book": "sobw",
        "ch": "VI"
      },
      {
        "text": "Gratitude will help you to own and control your own field of thought.",
        "book": "sobw",
        "ch": "V"
      }
    ]
  },
  {
    "id": "vision",
    "name": "On knowing what you want",
    "intro": "A vague wish sends nothing. Wattles asked for a clear, definite picture, held steadily, with the purpose to bring it about.",
    "quotes": [
      {
        "text": "You must form a clear and definite mental picture of what you want; you cannot transmit an idea unless you have it yourself.",
        "book": "sogr",
        "ch": "VIII"
      },
      {
        "text": "You can never get rich, or start the creative power into action, by sending out unformed longings and vague desires.",
        "book": "sogr",
        "ch": "VIII"
      },
      {
        "text": "That clear mental picture you must have continually in mind, as the sailor has in mind the port toward which he is sailing the ship; you must keep your face toward it all the time.",
        "book": "sogr",
        "ch": "VIII"
      },
      {
        "text": "Behind your clear vision must be the purpose to realize it; to bring it out in tangible expression.",
        "book": "sogr",
        "ch": "VIII"
      },
      {
        "text": "The answer to prayer is not according to your faith while you are talking, but according to your faith while you are working.",
        "book": "sogr",
        "ch": "VIII"
      }
    ]
  },
  {
    "id": "thought",
    "name": "On thought and attention",
    "intro": "How you act follows from how you think, and the will’s real job is choosing where your attention goes.",
    "quotes": [
      {
        "text": "A man’s way of doing things is the direct result of the way he thinks about things.",
        "book": "sogr",
        "ch": "IV"
      },
      {
        "text": "To think according to appearances is easy; to think truth regardless of appearances is laborious, and requires the expenditure of more power than any other work man is called upon to perform.",
        "book": "sogr",
        "ch": "IV"
      },
      {
        "text": "To get rich, you need only to use your will power upon yourself.",
        "book": "sogr",
        "ch": "IX"
      },
      {
        "text": "Keep your mind at home; it can accomplish more there than elsewhere.",
        "book": "sogr",
        "ch": "IX"
      },
      {
        "text": "The sole legitimate use of the will is in determining to what you shall give your attention, and what you shall think about the things to which your attention is given.",
        "book": "sobw",
        "ch": "VI"
      }
    ]
  },
  {
    "id": "action",
    "name": "On acting now, where you are",
    "intro": "Thought is only half. The other half is action: today, in the place and work you already have, each thing done well.",
    "quotes": [
      {
        "text": "By thought, the thing you want is brought to you; by action you receive it.",
        "book": "sogr",
        "ch": "XI"
      },
      {
        "text": "Do not wait for a change of environment before you act; get a change of environment by action.",
        "book": "sogr",
        "ch": "XI"
      },
      {
        "text": "You cannot act where you are not; you cannot act where you have been, and you cannot act where you are going to be; you can act only where you are.",
        "book": "sogr",
        "ch": "XI"
      },
      {
        "text": "Do not bother as to whether yesterday’s work was well done or ill done; do to-day’s work well.",
        "book": "sogr",
        "ch": "XI"
      },
      {
        "text": "Do, every day, ALL that can be done that day.",
        "book": "sogr",
        "ch": "XII"
      },
      {
        "text": "It is really not the number of things you do, but the EFFICIENCY of each separate action that counts.",
        "book": "sogr",
        "ch": "XII"
      },
      {
        "text": "The world is advanced only by those who more than fill their present places.",
        "book": "sogr",
        "ch": "XII"
      }
    ]
  },
  {
    "id": "create",
    "name": "On creating, not competing",
    "intro": "The turn at the centre of the book: you are to create, so that your gain leaves everyone else with more.",
    "quotes": [
      {
        "text": "You are to become a creator, not a competitor; you are going to get what you want, but in such a way that when you get it every other man will have more than he has now.",
        "book": "sogr",
        "ch": "V"
      },
      {
        "text": "You must get rid of the thought of competition. You are to create, not to compete for what is already created.",
        "book": "sogr",
        "ch": "V"
      },
      {
        "text": "Every man who becomes rich by competition throws down behind him the ladder by which he rises, and keeps others down; but every man who gets rich by creation opens a way for thousands to follow him, and inspires them to do so.",
        "book": "sogr",
        "ch": "IX"
      },
      {
        "text": "No one is kept in poverty by a shortness in the supply of riches; there is more than enough for all.",
        "book": "sogr",
        "ch": "III"
      }
    ]
  },
  {
    "id": "give",
    "name": "On giving more than you take",
    "intro": "Every exchange should leave the other person better off, and the pull toward power over others is the thing to watch.",
    "quotes": [
      {
        "text": "Give every man more in use value than you take from him in cash value; then you are adding to the life of the world by every business transaction.",
        "book": "sogr",
        "ch": "VI"
      },
      {
        "text": "Man’s highest happiness is found in the bestowal of benefits on those he loves; love finds its most natural and spontaneous expression in giving.",
        "book": "sogr",
        "ch": "I"
      },
      {
        "text": "Beware of the insidious temptation to seek for power over other men.",
        "book": "sogr",
        "ch": "XIV"
      },
      {
        "text": "Do not boast or brag of your success, or talk about it unnecessarily; true faith is never boastful.",
        "book": "sogr",
        "ch": "XIV"
      }
    ]
  },
  {
    "id": "hurry",
    "name": "On never hurrying",
    "intro": "Speed is fine. Hurry is the competitive mind coming back.",
    "quotes": [
      {
        "text": "Go as fast as you can, but never hurry.",
        "book": "sogr",
        "ch": "XIII"
      },
      {
        "text": "There is never any hurry on the creative plane; and there is no lack of opportunity.",
        "book": "sogr",
        "ch": "XIII"
      },
      {
        "text": "Remember that in the moment you begin to hurry you cease to be a creator and become a competitor; you drop back upon the old plane again.",
        "book": "sogr",
        "ch": "XIII"
      },
      {
        "text": "When you are in doubt, wait.",
        "book": "sogr",
        "ch": "XIII"
      }
    ]
  },
  {
    "id": "growth",
    "name": "On growth and becoming",
    "intro": "Desire, for Wattles, is life asking to be more; the best service you can give is to make the most of yourself.",
    "quotes": [
      {
        "text": "There is nothing wrong in wanting to get rich. The desire for riches is really the desire for a richer, fuller, and more abundant life; and that desire is praiseworthy.",
        "book": "sogr",
        "ch": "I"
      },
      {
        "text": "Desire is possibility seeking expression, or function seeking performance.",
        "book": "sogr",
        "ch": "I"
      },
      {
        "text": "Desire is a manifestation of power.",
        "book": "sogr",
        "ch": "XIII"
      },
      {
        "text": "The very best thing you can do for the whole world is to make the most of yourself.",
        "book": "sogr",
        "ch": "X"
      },
      {
        "text": "Do not wait for an opportunity to be all that you want to be; when an opportunity to be more than you are now is presented and you feel impelled toward it, take it.",
        "book": "sogr",
        "ch": "XV"
      },
      {
        "text": "Guard your speech. Never speak of yourself, your affairs, or of anything else in a discouraged or discouraging way.",
        "book": "sogr",
        "ch": "XVI"
      }
    ]
  },
  {
    "id": "truth",
    "name": "On time, happiness and truth",
    "intro": "From What is Truth? (1909), his short book of first principles.",
    "quotes": [
      {
        "text": "To be strong and wise is to be able to use time well; and to use time well is to become continually stronger and wiser.",
        "book": "wit",
        "ch": "I"
      },
      {
        "text": "Remember that the purpose of the creation is the happiness of all, including yourself",
        "book": "wit",
        "ch": "VI"
      },
      {
        "text": "Man’s highest good, and his real happiness can be attained only when he has abundance for every physical and mental need.",
        "book": "wit",
        "ch": "VII"
      },
      {
        "text": "The prayer of faith is really an affirmation; and an affirmation is the recognition of an existing fact.",
        "book": "wit",
        "ch": "VII"
      }
    ]
  }
],
  shared: [
    { text: 'By thought, the thing you want is brought to you. By action, you receive it.', verdict: 'Real, lightly changed',
      original: 'By thought, the thing you want is brought to you; by action you receive it.', book: 'sogr', ch: 'XI',
      note: 'Wattles wrote it as a single sentence.' },
    { text: 'The exercise of gratitude will never fail to strengthen your faith and renew your purpose.', verdict: 'Real',
      original: 'The exercise of GRATITUDE will never fail to strengthen your faith and renew your purpose.', book: 'sogr', ch: 'XIII',
      note: 'Word for word. Wattles set “gratitude” in capitals.' },
    { text: 'The purpose of life for man is growth.', verdict: 'Not in the books we checked',
      note: 'It isn’t in The Science of Getting Rich, The Science of Being Well or What is Truth? It may come from another Wattles book, such as The Science of Being Great, which we haven’t checked against an original printing.' },
    { text: 'Set your ideal as near to perfection as your imagination is capable of forming the conception.', verdict: 'Not in the books we checked',
      note: 'Not in any of the three books above. It may come from another of his books.' },
    { text: 'Nothing can go wrong in this world but yourself.', verdict: 'Not in the books we checked',
      note: 'Not in any of the three books above.' },
  ],
  about: [
    'Wallace D. Wattles (1860–1911) was an American writer of the New Thought movement. His best-known book, The Science of Getting Rich, was published in 1910 by Elizabeth Towne of Holyoke, Massachusetts, who also published his writing in her magazine, The Nautilus.',
    'The same year brought The Science of Being Well, and he also wrote The Science of Being Great. He died in 1911. Nearly a century later, Rhonda Byrne credited The Science of Getting Rich as an inspiration for The Secret.',
  ],
  healthNote: 'The Science of Being Well also gives health and diet advice from 1910. It is not medical advice, and we don’t quote it; the lines here are about gratitude, attention and the will.',
  faq: [
    ['Are Wallace Wattles’ books free to read?', 'Yes. The Science of Getting Rich, The Science of Being Well and What is Truth? are all in the public domain and free on Project Gutenberg.'],
    ['What did Wallace Wattles say about gratitude?', 'That it is the whole of the inner work: “The whole process of mental adjustment and atonement can be summed up in one word, gratitude.” He believed a grateful mind stays fixed on the best and that faith is born of gratitude.'],
    ['What is Wallace Wattles best known for?', 'The Science of Getting Rich (1910), a short book on thinking and acting in “a Certain Way”. Rhonda Byrne credited it as an inspiration for The Secret.'],
    ['Why are some Wattles quotes online different from these?', 'Quotes drift as they are copied: punctuation changes, sentences get split or joined, and some lines get attributed to him that we can’t find in his books. Everything on this page was checked against the original texts.'],
    ['Can I use these quotes?', 'Yes. The books are in the public domain. A credit like “Wallace D. Wattles, The Science of Getting Rich (1910)” helps readers find the source.'],
  ],
};
