import { Module } from '@nestjs/common';
import { CategoriesService } from './categories.service';
import { CategoriesController } from './categories.controller';
import { DropdownsService } from './dropdowns.service';
import { DropdownsController } from './dropdowns.controller';

@Module({
  providers: [CategoriesService, DropdownsService],
  controllers: [CategoriesController, DropdownsController],
  exports: [CategoriesService, DropdownsService],
})
export class MasterDataModule {}
