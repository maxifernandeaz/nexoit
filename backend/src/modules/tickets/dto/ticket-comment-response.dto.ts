import { ApiProperty } from '@nestjs/swagger';
import {
  TicketListMetaDto,
  TicketUserSummaryDto,
} from './ticket-response.dto.js';

export class TicketCommentResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  ticketId!: string;

  @ApiProperty({ format: 'uuid' })
  organizationId!: string;

  @ApiProperty({ format: 'uuid' })
  authorUserId!: string;

  @ApiProperty({ type: () => TicketUserSummaryDto })
  author!: TicketUserSummaryDto;

  @ApiProperty({
    example: 'Se verificó la fuente de alimentación y se solicitó reemplazo.',
  })
  body!: string;

  @ApiProperty({ example: false })
  isInternal!: boolean;

  @ApiProperty({ example: '2026-11-28T12:30:00.000Z' })
  createdAt!: string;
}

export class TicketCommentListResponseDto {
  @ApiProperty({ type: () => [TicketCommentResponseDto] })
  items!: TicketCommentResponseDto[];

  @ApiProperty({ type: () => TicketListMetaDto })
  meta!: TicketListMetaDto;
}
