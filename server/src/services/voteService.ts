/** "הצביעו והשפיעו": הצעות להצבעה, שמות המצביעים ורעיונות חופשיים של חברים */
import { z } from 'zod';
import { prisma } from '../db';
import { AppError, notFound } from '../errors';
import { addDays, parseDateOnly, todayDateOnly, toDateOnly } from '../lib/dates';

export const VOTE_LIMIT = 4;
/** האפיון: "אחרי חודש זה מתאפס". כל הצבעה נספרת 30 יום מיום שניתנה */
export const VOTE_WINDOW_DAYS = 30;

export const proposalSchema = z.object({
  name: z.string().trim().min(1, 'יש להזין את שם ההצעה').max(200),
  published: z.boolean().default(false),
});

export async function board() {
  const [proposals, ideas] = await Promise.all([
    prisma.proposal.findMany({ include: { votes: { include: { member: true }, orderBy: { createdAt: 'asc' } } }, orderBy: { id: 'desc' } }),
    prisma.memberIdea.findMany({ include: { member: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
  ]);
  return {
    proposals: proposals.map((p) => ({
      id: p.id, name: p.name, addedDate: p.addedDate, published: p.published, votes: p.votes.length,
      voters: p.votes.map((v) => ({ memberId: v.memberId, memberName: `${v.member.firstName} ${v.member.lastName}`, date: toDateOnly(v.createdAt) })),
    })),
    ideas: ideas.map((i) => ({ id: i.id, memberId: i.memberId, memberName: `${i.member.firstName} ${i.member.lastName}`, date: toDateOnly(i.createdAt), text: i.text })),
  };
}

export async function createProposal(input: z.infer<typeof proposalSchema>) {
  await prisma.proposal.create({ data: { ...input, addedDate: todayDateOnly() } });
  return board();
}
export async function updateProposal(id: number, input: z.infer<typeof proposalSchema>) {
  await prisma.proposal.update({ where: { id }, data: input }).catch(() => { throw notFound('ההצעה'); });
  return board();
}

export const publicProposals = () => prisma.proposal.findMany({ where: { published: true }, select: { id: true, name: true }, orderBy: { id: 'desc' } });

export async function vote(proposalId: number, memberId: number) {
  const p = await prisma.proposal.findUnique({ where: { id: proposalId } });
  if (!p?.published) throw notFound('ההצעה');
  return prisma.$transaction(async (tx) => {
    if (await tx.proposalVote.findUnique({ where: { proposalId_memberId: { proposalId, memberId } } }))
      throw new AppError(409, 'ALREADY_VOTED', 'כבר הצבעת להצעה הזאת');
    const recent = await tx.proposalVote.count({ where: { memberId, createdAt: { gt: parseDateOnly(addDays(todayDateOnly(), -VOTE_WINDOW_DAYS)) } } });
    if (recent >= VOTE_LIMIT) throw new AppError(409, 'VOTE_LIMIT', `אפשר להצביע לעד ${VOTE_LIMIT} הצעות בחודש`);
    await tx.proposalVote.create({ data: { proposalId, memberId } });
    return { ok: true, remaining: VOTE_LIMIT - recent - 1 };
  });
}

export async function addIdea(memberId: number, text: string) {
  await prisma.memberIdea.create({ data: { memberId, text } });
  return { ok: true };
}
