import { api } from './api.js';
import * as storage from './storage.js';
import { config } from './config.js';

async function runDrawingAnimation(round, tickets, winner, uniqueBuyers) {
  const animationMessages = [];
  
  for (const buyer of uniqueBuyers) {
    if (buyer) {
      try {
        const msg = await api.sendMessage({
          chat_id: buyer.telegramId,
          text: `🔮 Drawing Round #${round.roundNumber} 🔮\n\n🎡 Spinning the lottery wheel...\n[ ➖ ➖ ➖ ➖ ➖ ]`
        });
        animationMessages.push({ buyerTelegramId: buyer.telegramId, messageId: msg.message_id });
      } catch (err) {
        console.error(`Failed to send initial animation frame to ${buyer.telegramId}:`, err);
      }
    }
  }

  const totalFrames = 5;
  for (let frame = 1; frame <= totalFrames; frame++) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    
    const randomTickets = [];
    for (let i = 0; i < 5; i++) {
      randomTickets.push(Math.floor(Math.random() * 100) + 1);
    }
    
    const frameText = `🔮 Drawing Round #${round.roundNumber} 🔮\n\n🎡 Selecting winning ticket...\n[ ${randomTickets.map(num => `🎫 ${String(num).padStart(2, '0')}`).join('  ')} ]`;
    
    await Promise.all(animationMessages.map(async (msgInfo) => {
      try {
        await api.editMessageText({
          chat_id: msgInfo.buyerTelegramId,
          message_id: msgInfo.messageId,
          text: frameText
        });
      } catch (err) {
        // ignore edit errors
      }
    }));
  }

  await new Promise((resolve) => setTimeout(resolve, 1500));

  const finalFrameText = `🔮 Drawing Round #${round.roundNumber} 🔮\n\n🎯 Drawing completed!\n[ 🎉 🎫 ${String(winner.ticketNumber).padStart(2, '0')} 🎉 ]`;
  await Promise.all(animationMessages.map(async (msgInfo) => {
    try {
      await api.editMessageText({
        chat_id: msgInfo.buyerTelegramId,
        message_id: msgInfo.messageId,
        text: finalFrameText
      });
    } catch (err) {
      // ignore
    }
  }));
  
  await new Promise((resolve) => setTimeout(resolve, 1500));
}

export async function finalizeRound(roundId) {
  const round = await storage.getRoundById(roundId);
  if (!round || (round.status !== 'open' && round.status !== 'closed')) {
    return;
  }

  const tickets = await storage.getTicketsForRound(round.id);
  if (!tickets.length) {
    await storage.markRoundAsDrawn(round.id, 0, 0);
    return;
  }

  const winningIndex = Math.floor(Math.random() * tickets.length);
  const winner = tickets[winningIndex];
  if (winner) {
    const uniqueBuyerIds = [...new Set(tickets.map(t => t.userId))];
    const uniqueBuyers = await Promise.all(uniqueBuyerIds.map(id => storage.getUserById(id)));

    // Run drawing animation
    await runDrawingAnimation(round, tickets, winner, uniqueBuyers);

    await storage.markRoundAsDrawn(round.id, winner.ticketNumber, winner.userId);
    
    // Calculate prize amount
    const totalTickets = tickets.length;
    const totalPot = totalTickets * round.ticketPrice;
    const prizePercentage = Number(await storage.getSetting('default_prize_percentage') || 70);
    const prizeAmount = totalPot * (prizePercentage / 100);
    
    // Credit the winner's wallet
    await storage.updateWalletBalance(winner.userId, prizeAmount);
    await storage.addTransaction(winner.userId, 'lottery_win', prizeAmount, round.id, `Won round #${round.roundNumber} with ticket ${winner.ticketNumber}`);
    
    // Notify everyone
    const winnerUser = await storage.getUserById(winner.userId);
    const winnerUsernameStr = winnerUser?.username ? `@${winnerUser.username}` : (winnerUser?.firstName || 'User');

    for (const buyer of uniqueBuyers) {
      if (buyer) {
        try {
          if (buyer.id === winner.userId) {
            await api.sendMessage({
              chat_id: buyer.telegramId,
              text: `🎉 Congratulations! You have won the lottery!\n\n👤 Winner Username: ${winnerUsernameStr}\n🎟️ Round: #${round.roundNumber}\n🎫 Winning Ticket: ${winner.ticketNumber}\n💰 Prize of ${prizeAmount} has been credited to your wallet!`
            });
          } else {
            await api.sendMessage({
              chat_id: buyer.telegramId,
              text: `ℹ️ Lottery round #${round.roundNumber} has been drawn.\nThe winning ticket was ${winner.ticketNumber}.\n\nWinner: ${winnerUsernameStr}\n\nBetter luck next time!`
            });
          }
        } catch (err) {
          console.error(`Failed to send post-draw message to user ${buyer.telegramId}:`, err);
        }
      }
    }
  }

  // Automatic round spanning removed (now managed via Admin Mini-App)
}

export async function maybeDrawRound(roundId) {
  const round = await storage.getRoundById(roundId);
  if (!round || round.status !== 'open') {
    return;
  }

  const tickets = await storage.getTicketsForRound(round.id);
  if (tickets.length >= round.maxTickets) {
    await storage.updateRound(round.id, { status: 'closed' });
    
    // Notify buyers
    const uniqueBuyerIds = [...new Set(tickets.map(t => t.userId))];
    const uniqueBuyers = await Promise.all(uniqueBuyerIds.map(id => storage.getUserById(id)));
    for (const buyer of uniqueBuyers) {
      if (buyer) {
        try {
          await api.sendMessage({
            chat_id: buyer.telegramId,
            text: `🎟️ Ticket sales for Round #${round.roundNumber} have ended! Stay tuned for the admin to start the drawing.`
          });
        } catch (err) {
          console.error(`Failed to notify user ${buyer.telegramId} of round close`, err);
        }
      }
    }
  }
}

export async function checkExpiredRounds() {
  // Time-based automatic expiration is disabled. 
  // Rounds now only finish when max tickets are sold, or if forcefully drawn.
  return;
}

export async function ensureRound() {
  const existingRound = await storage.getActiveRound();
  if (existingRound) {
    return existingRound;
  }

  return existingRound || null;
}
