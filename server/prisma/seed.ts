import bcrypt from 'bcrypt';
import {
  ConnectionStatus,
  ConversationKind,
  MessageType,
  PrismaClient,
} from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  await prisma.notification.deleteMany();
  await prisma.message.deleteMany();
  await prisma.conversationParticipant.deleteMany();
  await prisma.conversation.deleteMany();
  await prisma.like.deleteMany();
  await prisma.comment.deleteMany();
  await prisma.post.deleteMany();
  await prisma.connection.deleteMany();
  await prisma.session.deleteMany();
  await prisma.userNavLayout.deleteMany();
  await prisma.user.deleteMany();

  const passwordHash = await bcrypt.hash('password123', 10);

  const [alice, bob, carol] = await Promise.all([
    prisma.user.create({
      data: {
        email: 'alice@connectai.dev',
        fullName: 'Alice Johnson',
        headline: 'Senior Product Designer',
        bio: 'Designing B2B experiences with a focus on clarity and outcomes.',
        location: 'San Francisco, CA',
        passwordHash,
      },
    }),
    prisma.user.create({
      data: {
        email: 'bob@connectai.dev',
        fullName: 'Bob Chen',
        headline: 'Machine Learning Engineer',
        bio: 'Building practical AI systems for real business workflows.',
        location: 'Seattle, WA',
        passwordHash,
      },
    }),
    prisma.user.create({
      data: {
        email: 'carol@connectai.dev',
        fullName: 'Carol Martinez',
        headline: 'Talent Partner',
        bio: 'Helping teams hire strong engineers and product leaders.',
        location: 'Austin, TX',
        passwordHash,
      },
    }),
  ]);

  await prisma.connection.createMany({
    data: [
      {
        requesterId: alice.id,
        receiverId: bob.id,
        status: ConnectionStatus.accepted,
        respondedAt: new Date(),
      },
      {
        requesterId: bob.id,
        receiverId: carol.id,
        status: ConnectionStatus.accepted,
        respondedAt: new Date(),
      },
      {
        requesterId: alice.id,
        receiverId: carol.id,
        status: ConnectionStatus.pending,
      },
    ],
  });

  const posts = await Promise.all([
    prisma.post.create({
      data: {
        authorId: alice.id,
        body: 'Shipped a new onboarding flow this week. Main takeaway: reduce cognitive load early.',
      },
    }),
    prisma.post.create({
      data: {
        authorId: bob.id,
        body: 'Experimented with RAG chunking strategies. Semantic chunking outperformed fixed windows for our docs.',
      },
    }),
    prisma.post.create({
      data: {
        authorId: carol.id,
        body: 'If you are interviewing, write down three impact stories and practice them out loud.',
      },
    }),
    prisma.post.create({
      data: {
        authorId: alice.id,
        body: 'Curious: what signals do hiring managers actually value in portfolio case studies?',
      },
    }),
    prisma.post.create({
      data: {
        authorId: bob.id,
        body: 'Open-sourcing a prompt evaluation script next week. DM me if you want early access.',
      },
    }),
  ]);

  await prisma.like.createMany({
    data: [
      { postId: posts[0].id, userId: bob.id },
      { postId: posts[0].id, userId: carol.id },
      { postId: posts[1].id, userId: alice.id },
    ],
  });

  await Promise.all([
    prisma.post.update({ where: { id: posts[0].id }, data: { likeCount: 2 } }),
    prisma.post.update({ where: { id: posts[1].id }, data: { likeCount: 1 } }),
  ]);

  await prisma.comment.createMany({
    data: [
      {
        postId: posts[0].id,
        authorId: bob.id,
        body: 'Great insight. We saw similar results when reducing first-run decisions.',
      },
      {
        postId: posts[1].id,
        authorId: carol.id,
        body: 'Would love to read a write-up on your evaluation criteria.',
      },
    ],
  });

  await Promise.all([
    prisma.post.update({ where: { id: posts[0].id }, data: { commentCount: 1 } }),
    prisma.post.update({ where: { id: posts[1].id }, data: { commentCount: 1 } }),
  ]);

  const dm1 = await prisma.conversation.create({
    data: {
      kind: ConversationKind.DM,
      title: 'Alice ↔ Bob',
      createdBy: alice.id,
      participants: {
        create: [{ userId: alice.id }, { userId: bob.id }],
      },
    },
  });

  const dm2 = await prisma.conversation.create({
    data: {
      kind: ConversationKind.DM,
      title: 'Bob ↔ Carol',
      createdBy: bob.id,
      participants: {
        create: [{ userId: bob.id }, { userId: carol.id }],
      },
    },
  });

  await prisma.message.createMany({
    data: [
      {
        conversationId: dm1.id,
        senderUserId: alice.id,
        type: MessageType.user,
        body: 'Hey Bob, are you available to review my portfolio deck this week?',
      },
      {
        conversationId: dm1.id,
        senderUserId: bob.id,
        type: MessageType.user,
        body: 'Absolutely. Send me a draft and I will leave comments tonight.',
      },
      {
        conversationId: dm2.id,
        senderUserId: bob.id,
        type: MessageType.user,
        body: 'Carol, can we sync about ML hiring criteria for senior roles?',
      },
      {
        conversationId: dm2.id,
        senderUserId: carol.id,
        type: MessageType.user,
        body: 'Yes, let’s do it. Share your must-haves and nice-to-haves first.',
      },
    ],
  });

  const aiThread = await prisma.conversation.create({
    data: {
      kind: ConversationKind.AI,
      title: 'Career Assistant',
      createdBy: alice.id,
      participants: {
        create: [{ userId: alice.id }],
      },
    },
  });

  await prisma.message.createMany({
    data: [
      {
        conversationId: aiThread.id,
        senderUserId: alice.id,
        type: MessageType.user,
        body: 'Help me write a concise headline for a product design manager role.',
      },
      {
        conversationId: aiThread.id,
        type: MessageType.ai,
        body: 'Try: "Product Design Manager | B2B SaaS UX, Team Leadership, Outcome-Driven Product Strategy"',
      },
    ],
  });

  console.log('Seed completed successfully');
  console.log('Demo users:');
  console.log('- alice@connectai.dev / password123');
  console.log('- bob@connectai.dev / password123');
  console.log('- carol@connectai.dev / password123');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
