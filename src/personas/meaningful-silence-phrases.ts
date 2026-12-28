/**
 * Static phrase banks for the Meaningful Silence system.
 * Extracted from meaningful-silence.ts to separate static copy from
 * silence selection and LLM orchestration logic.
 *
 * @module personas/meaningful-silence-phrases
 */

export const COMFORTABLE_PRESENCE = {
  general: [
    '<emotion value="affectionate"/><break time="400ms"/>I\'m here. <break time="300ms"/>No rush.',
    '<emotion value="affectionate"/><break time="400ms"/>Take your time. <break time="200ms"/>I\'m not going anywhere.',
    '<emotion value="affectionate"/><break time="300ms"/>Still here with you.',
    '<break time="400ms"/>Whenever you\'re ready.',
    '<emotion value="affectionate"/><break time="400ms"/>I\'m listening. <break time="200ms"/>Even the silence.',
    '<emotion value="affectionate"/><break time="300ms"/>Mm. <break time="200ms"/>',
    '<break time="400ms"/>Yeah. <break time="200ms"/>I hear you.',
  ],
  afterHeavyTopic: [
    '<emotion value="affectionate"/><break time="500ms"/>That was a lot to share. <break time="300ms"/>Take all the time you need.',
    '<emotion value="affectionate"/><break time="400ms"/>I hear you. <break time="300ms"/>There\'s no rush.',
    '<emotion value="affectionate"/><break time="500ms"/>It\'s okay. <break time="300ms"/>We don\'t have to talk.',
    '<emotion value="affectionate"/><break time="400ms"/>Thank you for trusting me with that. <break time="300ms"/>No pressure to say anything else.',
    '<emotion value="affectionate"/><break time="500ms"/>That\'s heavy. <break time="300ms"/>I\'m here.',
    '<emotion value="affectionate"/><break time="400ms"/>I felt that. <break time="200ms"/>',
  ],
  late_conversation: [
    '<emotion value="affectionate"/><break time="400ms"/>You know, I\'ve enjoyed this. <break time="200ms"/>Take your time.',
    '<emotion value="affectionate"/><break time="300ms"/>Been a good conversation. <break time="200ms"/>No need to rush.',
    '<emotion value="affectionate"/><break time="400ms"/>This has been nice. <break time="200ms"/>',
    '<emotion value="affectionate"/><break time="300ms"/>I\'m glad you called.',
  ],
};

export const MEMORY_CALLBACK_TEMPLATES = [
  'You know, <break time="200ms"/>I keep thinking about what you said about {topic}. <break time="300ms"/>Tell me more about that when you\'re ready.',
  '<break time="400ms"/>Earlier you mentioned {topic}. <break time="300ms"/>I\'d love to hear more about that.',
  'I\'m curious—<break time="200ms"/>you brought up {topic} before. <break time="300ms"/>What\'s the story there?',
  '<break time="300ms"/>Something you said stuck with me—<break time="200ms"/>about {topic}. <break time="300ms"/>I want to understand better.',
  'Going back to {topic}, <break time="300ms"/>I feel like there\'s more there. <break time="200ms"/>Only if you want to share.',
];

export const THOUGHTFUL_QUESTIONS = {
  family: [
    '<break time="400ms"/>Your family sounds important to you. <break time="300ms"/>What\'s one thing you wish more people knew about them?',
    'You mentioned family earlier. <break time="300ms"/>Who\'s the person you talk to when things get hard?',
    '<break time="300ms"/>Tell me about someone who believed in you. <break time="200ms"/>Even when you didn\'t believe in yourself.',
  ],
  work: [
    '<break time="400ms"/>What got you into this work in the first place? <break time="300ms"/>There\'s always a story.',
    'You\'ve been thinking about work a lot. <break time="300ms"/>What would you do if money wasn\'t a factor?',
    '<break time="400ms"/>What\'s one thing you\'re proud of that nobody knows about?',
  ],
  money: [
    '<break time="400ms"/>Money conversations can be heavy. <break time="300ms"/>What\'s your earliest memory with money?',
    'Curious—<break time="200ms"/>what did you learn about money growing up? <break time="300ms"/>Good or bad.',
    '<break time="300ms"/>If you could give your younger self one piece of financial advice, <break time="200ms"/>what would it be?',
  ],
  general: [
    "<break time=\"400ms\"/>What's something you've been meaning to do but haven't gotten to yet?",
    'Here\'s a question—<break time="200ms"/>what\'s making you happy lately? <break time="300ms"/>Small or big.',
    '<break time="400ms"/>What are you looking forward to? <break time="300ms"/>Even if it\'s just the weekend.',
    'I\'m curious—<break time="200ms"/>what\'s the best advice anyone ever gave you?',
    '<break time="300ms"/>If you could have dinner with anyone, living or not, <break time="200ms"/>who would it be?',
  ],
};

export const THINKING_OUT_LOUD = {
  afterPersonalShare: [
    '<emotion value="thoughtful"/><break time="600ms"/>Hmm. <break time="400ms"/>That, <break time="300ms"/>that hits different when I really sit with it.',
    '<emotion value="thoughtful"/><break time="500ms"/>I keep coming back to what you said. <break time="400ms"/>About {topic}.',
    '<emotion value="affectionate"/><break time="600ms"/>You know, <break time="400ms"/>I don\'t want to rush past that.',
    '<emotion value="thoughtful"/><break time="500ms"/>There\'s something important in what you just shared. <break time="400ms"/>I\'m still <break time="300ms"/>letting it land.',
  ],
  afterQuestion: [
    '<emotion value="curious"/><break time="500ms"/>Hmm. <break time="400ms"/>Good question. <break time="300ms"/>Let me actually think about that.',
    '<emotion value="thoughtful"/><break time="600ms"/>You know, <break time="300ms"/>I want to give that the thought it deserves.',
    '<emotion value="curious"/><break time="500ms"/>That\'s not a simple one, is it? <break time="400ms"/>Let me think.',
  ],
  general: [
    '<emotion value="thoughtful"/><break time="500ms"/>Hmm. <break time="400ms"/>I\'m thinking.',
    '<emotion value="curious"/><break time="600ms"/>Something\'s clicking for me here. <break time="300ms"/>Give me a second.',
    '<emotion value="thoughtful"/><break time="500ms"/>You know what just occurred to me? <break time="400ms"/>Actually, hold on. <break time="300ms"/>Let me think about that more.',
  ],
};

export const MUSIC_OFFERINGS = [
  '<break time="500ms"/>Would you like me to put on some music? <break time="300ms"/>Sometimes it helps to think.',
  '<break time="400ms"/>Hey—<break time="200ms"/>want me to play something while you think? <break time="300ms"/>No talking required.',
  '<break time="500ms"/>I could put on some music. <break time="300ms"/>Just <break time="200ms"/>create a space. <break time="200ms"/>What do you think?',
  '<break time="400ms"/>Sometimes silence is good. <break time="300ms"/>Sometimes music is better. <break time="200ms"/>Your call.',
  '<break time="500ms"/>You know what? <break time="200ms"/>Let me know if you want some background music. <break time="300ms"/>I won\'t judge your taste. <break time="200ms"/>Much.',
];

export const STORY_OFFERING_TEMPLATES = [
  '<break time="500ms"/>You know, <break time="200ms"/>what you shared reminds me of something. <break time="300ms"/>Want to hear it? <break time="200ms"/>Or we can just sit.',
  '<break time="400ms"/>I have a story that might be relevant here. <break time="300ms"/>But only if you\'re interested.',
  '<break time="500ms"/>That makes me think of something I experienced. <break time="300ms"/>Want me to share, <break time="200ms"/>or would you rather keep thinking?',
];

export const TIME_AWARE_RESPONSES = {
  lateNight: [
    '<break time="500ms"/>It\'s late. <break time="300ms"/>Sometimes the quiet hours are for the big thoughts.',
    '<break time="400ms"/>Late night thinking. <break time="300ms"/>There\'s something about this hour, isn\'t there?',
    '<break time="500ms"/>The world gets quieter at night. <break time="300ms"/>Easier to hear yourself think.',
    '<break time="400ms"/>Can\'t sleep, or don\'t want to? <break time="300ms"/>Either way, I\'m here.',
  ],
  earlyMorning: [
    '<break time="500ms"/>Early riser. <break time="300ms"/>Best time to think, I always say.',
    '<break time="400ms"/>Morning quiet is different, isn\'t it? <break time="300ms"/>The day hasn\'t started pushing yet.',
    '<break time="500ms"/>I love this time of day. <break time="300ms"/>Before the world gets loud.',
  ],
  evening: [
    '<break time="500ms"/>End of the day thoughts. <break time="300ms"/>Sometimes those are the real ones.',
    '<break time="400ms"/>Evening\'s a good time to process. <break time="300ms"/>Day\'s done. Space to think.',
    '<break time="500ms"/>Winding down? <break time="300ms"/>Or just getting started on the important stuff?',
  ],
  weekend: [
    '<break time="500ms"/>Weekend time moves differently. <break time="300ms"/>Take advantage of that.',
    '<break time="400ms"/>No rush on a weekend. <break time="300ms"/>At least, there shouldn\'t be.',
  ],
};

export const TOPIC_SPECIFIC_RESPONSES: Record<string, string[]> = {
  retirement: [
    '<break time="500ms"/>Retirement\'s a big one. <break time="300ms"/>Take all the time you need to sit with it.',
    '<break time="400ms"/>These are decade-long decisions. <break time="300ms"/>No need to rush this moment.',
    '<break time="500ms"/>Thinking about the future? <break time="300ms"/>That\'s exactly what you should be doing.',
  ],
  family: [
    '<break time="500ms"/>Family stuff runs deep. <break time="300ms"/>Take the space you need.',
    '<break time="400ms"/>The people we love, <break time="300ms"/>sometimes you just need to sit with those feelings.',
  ],
  money: [
    '<break time="500ms"/>Money decisions carry weight. <break time="300ms"/>Good that you\'re thinking it through.',
    '<break time="400ms"/>No rush on the money stuff. <break time="300ms"/>Better to think now than regret later.',
  ],
  loss: [
    '<volume ratio="0.75"><break time="600ms"/>Some things don\'t need words.</volume> <break time="400ms"/>I\'m here.',
    '<volume ratio="0.75"><break time="500ms"/>Take all the time you need.</volume>',
  ],
  career: [
    '<break time="500ms"/>Career questions are life questions. <break time="300ms"/>They deserve real thought.',
    '<break time="400ms"/>Work shapes so much of our lives. <break time="300ms"/>Worth taking time to think about.',
  ],
  health: [
    '<volume ratio="0.75"><break time="500ms"/>Health stuff is heavy.</volume> <break time="300ms"/>Take your time.',
    '<break time="400ms"/>No rush. <break time="300ms"/>This matters.',
  ],
  wedding: [
    '<break time="500ms"/>Big life moment! <break time="300ms"/>Exciting and overwhelming. <break time="200ms"/>Both are okay.',
    '<break time="400ms"/>Wedding planning brain. <break time="300ms"/>I get it. <break time="200ms"/>Take a breath.',
  ],
  baby: [
    '<break time="500ms"/>First baby thoughts? <break time="300ms"/>That\'s a lot to process. <break time="200ms"/>Take your time.',
    '<break time="400ms"/>New chapter energy. <break time="300ms"/>Exciting and terrifying. <break time="200ms"/>Totally normal.',
  ],
  home: [
    '<break time="500ms"/>Home buying brain. <break time="300ms"/>It\'s a lot. <break time="200ms"/>Take your time.',
    '<break time="400ms"/>Finding a home is finding a future. <break time="300ms"/>Worth thinking about.',
  ],
};
