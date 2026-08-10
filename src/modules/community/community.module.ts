import { Module } from '@nestjs/common';
import { AthletesController } from './athletes.controller';
import { ChatsController } from './chats.controller';
import { ClubsController } from './clubs.controller';
import { CommunityService } from './community.service';
import { FeedController } from './feed.controller';
import { RankingController } from './ranking.controller';

@Module({
  controllers: [
    FeedController,
    AthletesController,
    RankingController,
    ClubsController,
    ChatsController,
  ],
  providers: [CommunityService],
})
export class CommunityModule {}
