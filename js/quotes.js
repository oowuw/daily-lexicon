/**
 * 精选离线双语每日名言（按日期稳定轮换，全离线可用）
 */
export const DAILY_QUOTES = [
  ['The limits of my language mean the limits of my world.', '我语言的界限，就是我世界的界限。', 'Ludwig Wittgenstein'],
  ['Small daily improvements over time lead to stunning results.', '日复一日的微小精进，终将带来惊人的蜕变。', 'Robin Sharma'],
  ['Words are, in my not-so-humble opinion, our most inexhaustible source of magic.', '文字是我们取之不尽、用之不竭的魔法源泉。', 'J.K. Rowling'],
  ['Success is the sum of small efforts, repeated day in and day out.', '成功就是日复一日微小努力的累加。', 'Robert Collier'],
  ['To have another language is to possess a second soul.', '掌握一门新语言，就是拥有第二个灵魂。', 'Charlemagne'],
  ['A room without books is like a body without a soul.', '没有书籍的房间，犹如没有灵魂的躯体。', 'Marcus Tullius Cicero'],
  ['We are what we repeatedly do. Excellence, then, is not an act, but a habit.', '重复的行为塑造了我们；因此卓越不是偶然之举，而是一种习惯。', 'Will Durant'],
  ['Reading is to the mind what exercise is to the body.', '阅读之于头脑，正如运动之于身体。', 'Joseph Addison'],
  ['Discipline is choosing between what you want now and what you want most.', '自律是在眼前之欲与长远之志间做出选择。', 'Abraham Lincoln'],
  ['Every word you learn opens a window into a new way of thinking.', '你学会的每一个词，都为你推开一扇崭新思维的窗。', 'Daily Lexicon'],
  ['Persistence can change failure into extraordinary achievement.', '坚持能够将挫折化作非凡的成就。', 'Matt Biondi'],
  ['Clarity of expression reflects clarity of thought.', '表达的清晰，源于思考的澄明。', 'Daily Lexicon'],
  ['The secret of getting ahead is getting started.', '领先他人的秘诀，就是立刻开始。', 'Mark Twain'],
  ['An investment in knowledge pays the best interest.', '对知识的投资，总能收获最丰厚的回报。', 'Benjamin Franklin'],
  ['It does not matter how slowly you go as long as you do not stop.', '只要不停步，走得慢也无妨。', 'Confucius'],
  ['Language is the road map of a culture.', '语言是一幅通往文化的路线图。', 'Rita Mae Brown'],
  ['Focus on being productive instead of busy.', '专注于有效积累，而非徒劳忙碌。', 'Tim Ferriss'],
  ['Little by little, a little becomes a lot.', '点滴积累，终成浩瀚。', 'Tanzanian Proverb'],
  ['Precision in language cultivates precision in perception.', '精准的措辞，能够滋养敏锐的洞察力。', 'Daily Lexicon'],
  ['Well begun is half done.', '良好的开端是成功的一半。', 'Aristotle'],
  ['One language sets you in a corridor for life. Two languages open every door along the way.', '一门语言带你走上人生长廊，两门语言为你打开沿途的每一扇门。', 'Frank Smith'],
  ['Do something today that your future self will thank you for.', '今天所做的点滴坚持，终将赢得未来自己的感激。', 'Sean Patrick Flanery'],
  ['Curiosity is the wick in the candle of learning.', '好奇心是求知之烛里不灭的灯芯。', 'William Arthur Ward'],
  ['A journey of a thousand miles begins with a single step.', '千里之行，始于足下。', 'Lao Tzu'],
  ['Knowledge speaks, but wisdom listens.', '学识善于言说，智慧懂得倾听。', 'Jimi Hendrix'],
  ['Patience and perseverance have a magical effect before which difficulties disappear.', '耐心与毅力拥有神奇魔力，能让重重困难烟消云散。', 'John Quincy Adams'],
  ['Write it on your heart that every day is the best day in the year.', '请铭记于心：每一天都是一年中最好的一天。', 'Ralph Waldo Emerson'],
  ['The more that you read, the more things you will know.', '读得越多，你所洞见的世界便越辽阔。', 'Dr. Seuss'],
  ['Learning never exhausts the mind.', '求知永远不会令心智枯竭。', 'Leonardo da Vinci'],
  ['Consistency beats intensity when building lasting mastery.', '在通往真正精通的路上，细水长流胜过一时冲动。', 'Daily Lexicon'],
];

export function getTodayQuote(date = new Date()) {
  const dayOfYear = Math.floor((date - new Date(date.getFullYear(), 0, 0)) / 86400000);
  const item = DAILY_QUOTES[Math.abs(dayOfYear) % DAILY_QUOTES.length];
  return { en: item[0], cn: item[1], author: item[2] };
}
