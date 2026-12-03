import { Request, Response, NextFunction } from 'express';
import { Album } from '../models/Album';

export const getAlbums = async (req: Request, res: Response) => {
  try {
    const albums = await Album.find();
    res.json(albums);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching albums' });
  }
};

export const getAlbum = async (req: Request, res: Response) => {
  try {
    const album = await Album.findById(req.params.id);
    if (!album) {
      return res.status(404).json({ message: 'Album not found' });
    }
    res.json(album);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching album' });
  }
};

export const createAlbum = async (req: Request, res: Response) => {
  try {
    const album = new Album(req.body);
    await album.save();
    res.status(201).json(album);
  } catch (error) {
    res.status(400).json({ message: 'Error creating album' });
  }
};

export const updateAlbum = async (req: Request, res: Response) => {
  try {
    const album = await Album.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!album) {
      return res.status(404).json({ message: 'Album not found' });
    }
    res.json(album);
  } catch (error) {
    res.status(400).json({ message: 'Error updating album' });
  }
};

export const deleteAlbum = async (req: Request, res: Response) => {
  try {
    const album = await Album.findByIdAndDelete(req.params.id);
    if (!album) {
      return res.status(404).json({ message: 'Album not found' });
    }
    res.json({ message: 'Album deleted' });
  } catch (error) {
    res.status(500).json({ message: 'Error deleting album' });
  }
};

// Add other controller methods...